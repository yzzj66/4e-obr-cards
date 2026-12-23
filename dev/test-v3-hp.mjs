// v3.0 C11 / B5 / Bug2 自测（纯 Node，无浏览器）：node dev/test-v3-hp.mjs
// 覆盖：
//   · 权限：owner + locked 可编辑；非 owner 不可；GM 任意；createdUserId 缺失兼容；
//   · hp-edit-page.js 非 GM 只在 hp.hide=true 时自动关闭（locked 不再关窗 / 不门禁 owner 编辑）；
//   · 首屏先用 token 本身数据（hpEditView(meta, null)）再异步补角色卡；卡超时 / 缓存 / 重试；
//   · hpEditView token 优先、卡补缺；hpEditReadOnly 可见性锁语义；
//   · info / hp-edit 的 modulepreload、加载失败重试、hp-edit 8 秒兜底与清掉；
//   · track.js mayEditItem 与 hp-edit-core mayEditToken 同口径（假 OBR 行为断言）。
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..");
let fail = 0;
const ok = (m) => console.log("  ok   " + m);
const bad = (m) => { fail++; console.log("  FAIL " + m); };

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const VER = JSON.parse(read("manifest.json")).version;
const hpPage = read("assets/hp-edit-page.js");
const hpCore = read("assets/hp-edit-core.js");
const hpHtml = read("hp-edit.html");
const infoHtml = read("info.html");
const infoJs = read("assets/info.js");
const trackJs = read("assets/track.js");

/* ---------------------------------------------------------------------------
 * 1) 临时目录：hp-edit-core.js（纯模块）直接导入
 * ------------------------------------------------------------------------- */
const tmp = path.join(os.tmpdir(), "4enext-v3-hp-test");
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(path.join(tmp, "assets"), { recursive: true });
fs.mkdirSync(path.join(tmp, "vendor"), { recursive: true });
fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ type: "module" }), "utf8");
for (const f of ["hp-edit-core.js", "cards-core.js", "cards-scene.js", "common.js", "track.js"]) {
  fs.copyFileSync(path.join(ROOT, "assets", f), path.join(tmp, "assets", f));
}
fs.writeFileSync(path.join(tmp, "vendor", "obr-sdk.js"),
  "export default globalThis.__OBR__;\n", "utf8");

const H = await import(pathToFileURL(path.join(tmp, "assets", "hp-edit-core.js")).href);

console.log("\n== A) 权限：owner locked 可编辑 / 非 owner 不可 / GM 任意");
{
  const tok = { id: "t1", createdUserId: "owner" };
  if (H.mayEditToken(tok, "GM", "other") === true) ok("GM 可编辑任意 token");
  else bad("GM 居然不能编辑别人的 token");
  if (H.mayEditToken(tok, "PLAYER", "owner") === true) ok("owner 可编辑自己的 token");
  else bad("owner 不能编辑自己的 token");
  if (H.mayEditToken(tok, "PLAYER", "other") === false) ok("非 owner 玩家不可编辑");
  else bad("非 owner 玩家居然可编辑");
  if (H.mayEditToken({ id: "t2" }, "PLAYER", "any") === true &&
    H.mayEditToken({ id: "t3", createdUserId: "" }, "PLAYER", "any") === true)
    ok("createdUserId 缺失 / 空：按既有兼容处理为可编辑");
  else bad("createdUserId 缺失 / 空时权限兼容丢失");
  if (H.mayEditToken(null, "GM", "x") === false) ok("没有 token → 不可编辑");
  else bad("null token 居然可编辑");
  const hiddenTok = { id: "t-hide", createdUserId: "owner", metadata: { "com.4enext-owlbear/hp": { hide: true } } };
  let hiddenWrote = false;
  const hiddenRes = await H.writeHpEdit({
    getItems: async () => [hiddenTok],
    updateItems: async (ids, fn) => { hiddenWrote = true; fn([JSON.parse(JSON.stringify(hiddenTok))]); },
    getRole: async () => "PLAYER",
    getId: async () => "owner"
  }, "t-hide", { cur: 1, max: 1 });
  if (!hiddenRes.ok && /已隐藏/.test(hiddenRes.message) && !hiddenWrote)
    ok("hp.hide=true：非 GM owner 的写入也被拒绝（连写盘回调都不进入）");
  else bad("hp.hide 的写入拒绝缺失：" + JSON.stringify(hiddenRes));
}
{
  const lockedMeta = { locked: true };
  if (H.hpEditReadOnly(lockedMeta, "GM") === false &&
    H.hpEditReadOnly(lockedMeta, "PLAYER") === true &&
    H.hpEditReadOnly(lockedMeta, "PLAYER", true) === false &&
    H.hpEditReadOnly({ locked: false }, "PLAYER") === false)
    ok("hpEditReadOnly：可见性锁（GM / owner 不受限；非 owner + locked 为 true）");
  else bad("hpEditReadOnly 可见性锁语义不对");
  if (hpCore.indexOf("if (isOwner === true) return false;") >= 0) ok("hpEditReadOnly 支持 isOwner 第三参（可省略，兼容二参）");
  else bad("hpEditReadOnly 没接 isOwner");
}
/* track.js 的 mayEditItem 行为断言（假 OBR） */
{
  let roleNow = "PLAYER";
  let idNow = "owner";
  const store = {};
  globalThis.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
  globalThis.location = { href: "https://example.test/info.html" };
  globalThis.__OBR__ = {
    isAvailable: true,
    notification: { show: async () => undefined },
    player: { getRole: async () => roleNow, getId: async () => idNow },
    room: { getMetadata: async () => ({}), setMetadata: async () => undefined },
    scene: {
      getMetadata: async () => ({}), setMetadata: async () => undefined,
      items: { getItems: async () => [], updateItems: async () => undefined }
    }
  };
  const T = await import(pathToFileURL(path.join(tmp, "assets", "track.js")).href);
  const mine = { id: "t1", createdUserId: "owner" };
  const other = { id: "t2", createdUserId: "other" };
  const missing = { id: "t3" };
  const empty = { id: "t4", createdUserId: "" };
  roleNow = "PLAYER"; idNow = "owner";
  if (await T.mayEditItem(mine) === true && await T.mayEditItem(other) === false &&
    await T.mayEditItem(missing) === true && await T.mayEditItem(empty) === true)
    ok("track.js mayEditItem 与 mayEditToken 同口径：自己的可改 / 别人的不可 / 缺失或空兼容可改");
  else bad("track.js mayEditItem 口径没有与 mayEditToken 统一");
  roleNow = "GM"; idNow = "gm";
  if (await T.mayEditItem(other) === true) ok("track.js mayEditItem：GM 任意");
  else bad("track.js mayEditItem：GM 任意失败");
}

console.log("\n== B) 首屏 token 先渲染（源码结构 + hpEditView/hpEditCore）");
{
  const iLoad = hpPage.indexOf("async function load()");
  const iRefresh = hpPage.indexOf("function refreshNote()");
  const loadSrc = iLoad >= 0 ? hpPage.slice(iLoad, iRefresh > iLoad ? iRefresh : undefined) : "";
  const iFirst = loadSrc.indexOf("hpEditView(meta, null)");
  const iCard = loadSrc.indexOf("applyCardDefaults(item, gen, false)");
  if (iFirst >= 0 && iCard > iFirst) ok("load 先用 hpEditView(meta, null) 填 token 数据，之后再 applyCardDefaults");
  else bad("load 没有先 token 后角色卡（iFirst=" + iFirst + " iCard=" + iCard + "）");
  if (iFirst >= 0 && loadSrc.indexOf("paintView(view)", iFirst) > 0 &&
    loadSrc.indexOf("bootDone()", iFirst) > 0 &&
    loadSrc.indexOf("setEditable(state.editable)", iFirst) > 0)
    ok("token 首屏：paintView + setEditable + bootDone 都在异步取卡之前");
  else bad("token 首屏没有立即 paintView / setEditable / bootDone");
  if (loadSrc.indexOf("await cardDefaults") < 0 && loadSrc.indexOf("await applyCardDefaults") < 0)
    ok("load 没有 await 角色卡（卡推导不挡首屏）");
  else bad("load 还在 await 角色卡");
  if (hpPage.indexOf("var CARD_DEFAULTS_TIMEOUT_MS = 2500;") >= 0 &&
    hpPage.indexOf("withTimeout(computeCardDefaults(item), CARD_DEFAULTS_TIMEOUT_MS)") >= 0)
    ok("cardDefaults 有 2500ms 超时（withTimeout）");
  else bad("cardDefaults 没有 2500ms 超时");
  if (hpPage.indexOf("cardDefaultsCache") >= 0 && hpPage.indexOf("CARD_DEFAULTS_CACHE_MS") >= 0 &&
    hpPage.indexOf("glanceModulePromise") >= 0)
    ok("cardDefaults 有缓存 + glance.js 动态 import 复用同一个 promise");
  else bad("cardDefaults 缓存 / glance import 去重缺失");
  if (hpPage.indexOf('if (state.dirty) {') >= 0 && hpPage.indexOf("load skip fillForm (dirty)") >= 0)
    ok("卡数据回来时若用户已经 dirty → 不覆盖（保留用户输入）");
  else bad("卡数据回来后没有 dirty 保护");
  if (hpPage.indexOf("setCardRetry(true)") >= 0 && hpPage.indexOf("retryCardDefaults") >= 0 &&
    hpPage.indexOf("hpe-card-retry") >= 0 && hpHtml.indexOf('id="hpe-card-retry"') >= 0)
    ok("角色卡超时 / 失败 → 可读提示 + #hpe-card-retry 重试");
  else bad("角色卡超时 / 失败的可读提示 / 重试缺失");
}
{
  const view0 = H.hpEditView({ cur: 12, max: 20, defenses: { ac: 18, fort: 15, reflex: 16, will: 15 } }, null);
  if (view0.cur === 12 && view0.max === 20 && view0.defenses && view0.defenses.ac === 18)
    ok("hpEditView(meta, null)：只用 token 的 HP / 四防（首屏不等卡也填得出来）");
  else bad("hpEditView(meta, null) 没填出 token 的 hp：" + JSON.stringify(view0));
  const viewCard = H.hpEditView(
    { cur: 12, max: 20, defenses: { ac: 18, fort: 15, reflex: 16, will: 15 } },
    { max: 52, defenses: { ac: 20, fort: 18, reflex: 19, will: 17 }, name: "怪物" });
  if (viewCard.max === 20 && viewCard.cur === 12 && viewCard.defenses.fort === 15)
    ok("hpEditView(meta, card)：token 已有的值优先（不被角色卡上限盖掉）");
  else bad("hpEditView(meta, card) 把 token 的值盖掉了：" + JSON.stringify(viewCard));
  const viewFill = H.hpEditView({ cur: 5 }, { max: 30, defenses: { ac: 21, fort: 17, reflex: 18, will: 16 }, name: "补全" });
  if (viewFill.max === 30 && viewFill.cur === 5 && viewFill.defenses && viewFill.defenses.will === 16)
    ok("hpEditView：token 缺的字段（上限 / 四防）由角色卡补全，已有 cur 保留");
  else bad("hpEditView 没有从角色卡补缺：" + JSON.stringify(viewFill));
  const viewNoMeta = H.hpEditView(null, null);
  if (viewNoMeta.max === null && viewNoMeta.cur === null && viewNoMeta.defenses === null)
    ok("hpEditView(无 metadata, 无卡)：空字段保持 null（不会假装 0 / 20）");
  else bad("hpEditView 空数据时给出了假默认值：" + JSON.stringify(viewNoMeta));
}

console.log("\n== C) C11 页面守卫：非 GM 只在 hide=true 时自动关闭；locked 不再挡 owner");
{
  if (hpPage.indexOf('state.role !== "GM" && meta && meta.hide === true') >= 0)
    ok("页面守卫：非 GM 只在 hp.hide === true 时自动关闭");
  else bad("页面守卫没有改成只按 hp.hide 关闭");
  if (hpPage.indexOf("viewForGuard") < 0 && hpPage.indexOf("lockedForPlayer ||") < 0 &&
    hpPage.indexOf("state.editable = may && !lockedForPlayer") < 0)
    ok("旧的 locked 关窗 / 编辑门禁代码已移除（viewForGuard / may && !lockedForPlayer 不存在）");
  else bad("旧的 locked 编辑门禁还在");
  if (hpPage.indexOf("state.editable = may;") >= 0 && hpPage.indexOf("if (state.role === \"GM\") may = true;") >= 0 &&
    hpPage.indexOf("state.locked = lockedForPlayer && !state.editable;") >= 0)
    ok("可编辑状态 = mayEditToken（GM 兜底）；state.locked 仅作可见性锁（不再挡 owner）");
  else bad("可编辑状态没有改成 mayEditToken / locked 仍是门禁");
  if (hpPage.indexOf("if (isOwner) lockedForPlayer = false;") >= 0 &&
    hpPage.indexOf("if (lockedForPlayer)") < 0)
    ok("owner 即使 locked 也把 visibility lock 清为 false（仍可编辑）");
  else bad("owner locked 的处理不对");
  if (hpPage.indexOf("if (els.hide) els.hide.addEventListener(\"change\"") >= 0 &&
    hpPage.indexOf("function toggleHide()") >= 0 && hpPage.indexOf("{ hide: next }") >= 0)
    ok("隐藏勾选有 change 监听（写 hp.hide）");
  else bad("隐藏勾选没有接线");
  if (hpPage.indexOf("function fillMaskedForm(view)") >= 0 && hpPage.indexOf("fillForm masked (visibility locked)") >= 0)
    ok("非 owner + locked 时表单不显示精确数字（? 占位只读/掩码）");
  else bad("可见性锁掩码缺失");
  if (hpPage.indexOf("if (state.locked) fillMaskedForm(view);") >= 0) ok("所有回填走 paintView：locked 时不会把数字填回表单");
  else bad("回填没有统一走可见性锁");
  if (infoJs.indexOf("hp.hide === true || (!!hp.locked && !(token && viewerId && token.createdUserId === viewerId))") >= 0 &&
    infoJs.indexOf("maskHp: viewerRole !== \"GM\" &&") >= 0)
    ok("info.js 掩码保留 owner 例外（locked）且 hide 对非 GM 一律掩码");
  else bad("info.js 的 locked owner 例外 / hide 掩码被改了");
}

console.log("\n== D) B5 页面：单文件 bundle / 加载失败重试 / 8 秒兜底");
{
  const linkRe = /<link\b[^>]*>/g;
  const preloadsOf = (html) => {
    const out = [];
    for (const m of html.match(linkRe) || []) {
      if (!/rel=["']modulepreload["']/.test(m)) continue;
      const h = /href=["']([^"']+)["']/.exec(m);
      if (h) out.push(h[1]);
    }
    return out;
  };
  const infoP = preloadsOf(infoHtml);
  const hpP = preloadsOf(hpHtml);
  const need = (arr, x) => arr.indexOf(x) >= 0;
  if (infoP.length === 1 && infoP[0] === "assets/bundles/info.js?v=" + VER &&
    infoHtml.includes('src="assets/bundles/info.js?v=' + VER + '"'))
    ok("info.html：只预加载并加载一个 bundle（assets/bundles/info.js?v=" + VER + "）");
  else bad("info.html bundle 入口/预加载不对：" + JSON.stringify(infoP));
  if (hpP.length === 1 && hpP[0] === "assets/bundles/hp-edit-page.js?v=" + VER &&
    hpHtml.includes('src="assets/bundles/hp-edit-page.js?v=' + VER + '"'))
    ok("hp-edit.html：只预加载并加载一个 bundle（assets/bundles/hp-edit-page.js?v=" + VER + "）");
  else bad("hp-edit.html bundle 入口/预加载不对：" + JSON.stringify(hpP));
  const allPre = infoP.concat(hpP);
  const vers = allPre.map((u) => /[?&]v=([^&]+)/.exec(u)).filter(Boolean).map((m) => m[1]);
  if (vers.length > 0 && vers.every((v) => v === VER)) ok("modulepreload 的 ?v= 全部是 " + VER);
  else bad("modulepreload 的 ?v= 与版本不一致：" + JSON.stringify(vers));
  const infoBundle = read("assets/bundles/info.js"), hpBundle = read("assets/bundles/hp-edit-page.js");
  if (infoBundle.length > 200000 && hpBundle.length > 200000 &&
    infoJs.indexOf('from "./glance.js?v=' + VER + '"') >= 0 && hpPage.indexOf('from "./initiative.js?v=' + VER + '"') >= 0)
    ok("源码 import 仍供 Node 自测；打包产物 info = " + Math.round(infoBundle.length / 1024) + "KB / hp-edit = " +
      Math.round(hpBundle.length / 1024) + "KB（单文件，非空）");
  else bad("单文件 bundle 产物缺失或过小");
  if (infoBundle.indexOf("modulepreload") < 0 && hpBundle.indexOf("from \"./common.js\"") < 0 &&
    hpBundle.indexOf("import(\"./glance.js\")") < 0 && hpBundle.indexOf("static import") < 0)
    ok("bundle 内不再残留未解析的相对 import（所有静态依赖已内联）");
  else bad("bundle 里仍残留未打包的相对 import 语句");
  if (infoJs.indexOf("info-load-retry") >= 0 && infoJs.indexOf("location.reload()") >= 0 &&
    infoJs.indexOf("加载较慢（网络问题）") >= 0)
    ok("info.js loadingFail：可读失败提示 + 「重试」按钮（location.reload）");
  else bad("info.js 加载失败重试缺失");
  if (hpHtml.indexOf('id="hpe-boot"') >= 0 && hpHtml.indexOf('id="hpe-boot-retry"') >= 0 &&
    hpHtml.indexOf("setTimeout(showFallback, 8000)") >= 0 && hpHtml.indexOf("location.reload()") >= 0 &&
    hpHtml.indexOf("window.__hpEditBootDone") >= 0 && hpPage.indexOf("__hpEditBootDone") >= 0)
    ok("hp-edit.html：首屏占位 + 8 秒后显示可点击「重试」；页面启动后 __hpEditBootDone 清掉");
  else bad("hp-edit.html 8 秒兜底 / 重试 / 清掉缺失");
  if (hpHtml.indexOf('id="hpe-boot"') < hpHtml.indexOf('type="module"') &&
    hpHtml.indexOf("hpe-boot") >= 0 && hpHtml.indexOf("正在加载血条编辑") >= 0)
    ok("hp-edit.html：占位在模块脚本之前（脚本加载慢时先有可读占位）");
  else bad("hp-edit.html 首屏占位顺序不对");
  if (hpHtml.indexOf("<b id=\"hpe-name\">未命名</b>") < 0 && hpHtml.indexOf("读取中…") >= 0)
    ok("hp-edit.html 初始标题不是「未命名」");
  else bad("hp-edit.html 仍以「未命名」作为长期首屏默认");
}

console.log("\n== E) v3.1 当前生命框直接输 -36 / +36：按当前血量扣血 / 回血");
{
  const hurt = H.parseCurInput("-36", { cur: 99, max: 120 });
  const heal = H.parseCurInput("+36", { cur: 63, max: 120 });
  const capped = H.parseCurInput("+36", { cur: 99, max: 120 });
  const floored = H.parseCurInput("-200", { cur: 10, max: 120 });
  const plus = H.parseCurInput("＋12", { cur: 3, max: 20 });
  const shorthand = H.buildHpEditPatch(
    { cur: "-36", max: "120", temp: "0", defs: {} },
    { cur: 99, max: 120, temp: 0 });
  const oldNoCur = H.parseCurInput("-3", { max: 20 });
  if (hurt.ok && hurt.value === 63 && heal.ok && heal.value === 99 &&
    capped.ok && capped.value === 120 && floored.ok && floored.value === 0 && plus.ok && plus.value === 15)
    ok("-36 从 99 扣到 63；+36 从 63 回到 99；不超高 / 不低 0；全角 ＋ 也能用");
  else bad("+/- 当前生命解析不对：" + JSON.stringify({ hurt, heal, capped, floored, plus }));
  if (shorthand.ok && shorthand.patch.cur === 63 && shorthand.patch.max === 120)
    ok("buildHpEditPatch 把 -36 当 delta（不是设为 36，也不是把 -36 夹成 0），同次 max 120 仍保留");
  else bad("buildHpEditPatch delta 没接上：" + JSON.stringify(shorthand));
  if (oldNoCur.ok && oldNoCur.value === 0)
    ok("没有 base.cur 时 -3 仍按旧规则夹到 0（不破坏旧调用/旧自测）");
  else bad("旧 parseCurInput('-3') 兼容被破坏：" + JSON.stringify(oldNoCur));
  if (hpPage.includes('parseCurInput(f.cur, { max: patch.max, cur: b.cur })') || hpCore.includes("cur: b.cur"))
    ok("页面 commit 把编辑前 cur 传给 parseCurInput（delta 才能按当前值算）");
  else bad("buildHpEditPatch 没把 base.cur 传给 parseCurInput");
  if (hpPage.includes("fillOne(sourceEl, state.view)") && hpCore.includes("+36 / -36"))
    ok("保存成功后 fillOne 把输入框回填成计算后的数值（不会一直显示 +36 / -36）");
  else bad("delta 保存后的回填接线缺失");
  const infoTip = hpHtml.includes("+36") && hpHtml.includes("-36");
  if (infoTip) ok("hp-edit.html 的生命药丸 tooltip 提示可填 +36 / -36");
  else bad("hp-edit.html 没说明 delta 用法");
}

console.log("\n== F) v3.1 先攻输入框 = 卡片左上角的『先攻加值（预设）』，不是底部合计");
{
  if (hpPage.includes("els.init.value = entry && isFinite(Number(entry.bonus))") &&
    !hpPage.includes('els.init.value = entry && isFinite(Number(entry.init))'))
    ok("loadInitValue 没预设时读 entry.bonus（左上角），不再读 entry.init（底部合计）");
  else bad("loadInitValue 仍在显示底部合计 init");
  if (hpPage.includes("Number(entry.bonus) !== preset") && hpPage.includes("writeInitiative(setEntryBonus(st, itemId, preset))"))
    ok("打开编辑窗发现预设 ≠ 卡片左上角加值时，自动把它修回左上角（旧版留下的错位）");
  else bad("没有自动修复“已有预设但 left-top 加值未同步”");
  if (hpPage.includes("先攻加值预设") && hpHtml.includes("先攻加值（预设）") &&
    hpHtml.includes("对应卡片左上角") && !hpHtml.includes("先攻：填一个数字（合计）"))
    ok("先攻输入框的文案/提示明确是「先攻加值（预设）→ 卡片左上角」");
  else bad("先攻输入框文案仍让人误解为合计");
  if (hpPage.includes("setEntryBonus(st, itemId, val)") &&
    hpPage.includes("writeInitiative(setEntryBonus(st, itemId, val))"))
    ok("已加入先攻时改预设 → setEntryBonus 直接同步 entry.bonus（左上角），d20 合计自动重算");
  else bad("改预设没有同步现有先攻条的 bonus");
}

console.log(fail ? "\n" + fail + " 个问题" : "\n全部通过（v3.0 HP / 首屏 / bundle / v3.1 delta + 先攻加值）");
process.exit(fail ? 1 : 0);
