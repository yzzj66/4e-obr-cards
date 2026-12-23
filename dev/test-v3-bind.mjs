// v3.0 C12 自测（纯 Node，无浏览器）：node dev/test-v3-bind.mjs
// 覆盖：
//   · 解除绑定二次确认状态机（按钮文案 / 5 秒窗口 / 第二次点击才通过）；
//   · 绑定弹窗搜索（名字 / 种族 / 职业 / 等级）与已有绑定高亮所需数据；
//   · 绑定后加入先攻的纯逻辑（已在先攻保留；写失败 / token 不存在给中文原因）；
//   · bind.js 的静态接线（join=1 / unbind=1 / bindToken(itemId,null) / 成功 notify 后关闭 / 无 window.confirm）。
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..");
let fail = 0;
const ok = (m) => console.log("  ok   " + m);
const bad = (m) => { fail++; console.log("  FAIL " + m); };

const bindJs = fs.readFileSync(path.join(ROOT, "assets", "bind.js"), "utf8");
const bindHtml = fs.readFileSync(path.join(ROOT, "bind.html"), "utf8");
const commonJs = fs.readFileSync(path.join(ROOT, "assets", "common.js"), "utf8");
const css = fs.readFileSync(path.join(ROOT, "assets", "ui.css"), "utf8");
const VER = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8")).version;

const tmp = path.join(os.tmpdir(), "4enext-v3-bind-test");
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(path.join(tmp, "assets"), { recursive: true });
fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ type: "module" }), "utf8");
fs.copyFileSync(path.join(ROOT, "assets", "bind-core.js"), path.join(tmp, "assets", "bind-core.js"));
const B = await import(pathToFileURL(path.join(tmp, "assets", "bind-core.js")).href);

console.log("\n== A) 解除绑定二次确认（文案 / 5 秒状态机）");
{
  if (B.UNBIND_LABEL === "解除绑定" && B.UNBIND_CONFIRM_LABEL === "再点一次确认解除绑定" &&
    B.UNBIND_CONFIRM_MS === 5000)
    ok("文案：「解除绑定」→「再点一次确认解除绑定」；窗口 5 秒");
  else bad("二次确认文案 / 窗口常量不对");
  let now = 100000;
  const u = B.createUnbindConfirm(() => now);
  if (!u.isArmed() && u.label === "解除绑定") ok("初始：未确认态，按钮文案「解除绑定」");
  else bad("二次确认初始态不对");
  const first = u.click();
  if (first === false && u.isArmed() && u.label === "再点一次确认解除绑定")
    ok("第一次点击：不通过（返回 false），只进入确认态并改按钮文案");
  else bad("第一次点击就通过了 / 文案没改");
  now += 1000;
  const second = u.click();
  if (second === true && !u.isArmed() && u.label === "解除绑定")
    ok("5 秒内第二次点击：通过（返回 true）并复位确认态");
  else bad("第二次点击没有通过 / 没有复位");
  u.click();
  now += 5001;
  if (!u.isArmed() && u.label === "解除绑定") ok("超过 5 秒自动回到未确认态（必须重新点两次）");
  else bad("超过 5 秒确认态没有过期");
  const third = u.click();
  if (third === false && u.isArmed()) ok("过期后再点：只能重新进入确认态（不能直接解绑）");
  else bad("过期后的点击直接确认了");
  u.disarm();
  u.arm();
  if (u.isArmed() && u.label === B.UNBIND_CONFIRM_LABEL) ok("unbind=1 进入时可用 arm() 直接置为「再点一次确认解除绑定」");
  else bad("进入即确认态不可用");
}

console.log("\n== B) 已有绑定高亮 / 搜索");
{
  const cards = [
    { id: "a", name: "张三", char: { name: "张三", raceId: "人类 Human", classId: "战士 Fighter" } },
    { id: "b", name: "梅林", char: { name: "梅林", raceId: "精灵 Elf", classId: "法师 Wizard" } },
    { id: "c", name: "没有 meta 的卡", char: {} }
  ];
  const meta = {
    a: { name: "张三", race: "人类", cls: "战士", level: 3 },
    b: { name: "梅林", race: "精灵", cls: "法师", level: 7 }
  };
  const q = (s) => B.filterBindCards(cards, meta, s).map((c) => c.id).join(",");
  if (q("人类") === "a" && q("战士") === "a" && q("精灵") === "b" && q("法师") === "b")
    ok("搜索：名字 / 种族 / 职业（中文显示名，来自 cardMeta）都能命中");
  else bad("按种族 / 职业搜索不生效：" + JSON.stringify({ 人类: q("人类"), 战士: q("战士"), 精灵: q("精灵") }));
  if (q("梅林") === "b" && q("lv7") === "b" && q("") === "a,b,c" && q("  ") === "a,b,c")
    ok("搜索：卡名 / 等级（lv7）/ 空搜索显示全部");
  else bad("卡名 / 等级 / 空搜索不对：" + JSON.stringify({ 梅林: q("梅林"), lv7: q("lv7"), 空: q("") }));
  if (q("人类 战士") === "a" && q("人类 法师") === "")
    ok("搜索：空格分词，全部词都要命中");
  else bad("多词搜索不对：" + JSON.stringify({ 人类战士: q("人类 战士"), 人类法师: q("人类 法师") }));
  if (q("不存在") === "" && q("人类") !== "c") ok("不匹配 / 无 meta 的卡不会误命中");
  else bad("搜索过滤不对");
  if (B.bindCardSearchText(cards[2], null).indexOf("没有 meta 的卡") >= 0)
    ok("没有 meta 的卡仍能按卡名搜到");
  else bad("无 meta 卡不可搜索");
  if (bindJs.indexOf("filterBindCards(cards, metaById, searchEl && searchEl.value)") >= 0 &&
    bindJs.indexOf('(on ? " cur" : "")') >= 0 && bindJs.indexOf('aria-current="true"') >= 0 &&
    bindJs.indexOf("boundId != null && String(c.id) === String(boundId)") >= 0 &&
    bindJs.indexOf("getItemBinding(itemId)") >= 0)
    ok("bind.js 接上 filterBindCards；当前绑定按 String(id) 比较并高亮（cur / aria-current）");
  else bad("bind.js 搜索 / 已有卡片高亮接线缺失");
  if (css.indexOf(".bind-row.cur") >= 0 && css.indexOf("aria-current") < 0) ok("ui.css 有 .bind-row.cur 高亮样式");
  else bad("ui.css 缺已有绑定高亮样式");
  if (bindHtml.indexOf('id="q"') >= 0 && bindHtml.indexOf('id="list"') >= 0 &&
    bindHtml.indexOf('id="sub"') >= 0 && bindHtml.indexOf('id="bind-msg"') >= 0 &&
    bindHtml.indexOf('id="unbind"') >= 0)
    ok("bind.html：搜索框 / 列表 / 状态 / 错误提示 / 解除按钮 DOM id 齐全");
  else bad("bind.html DOM id 缺失");
}

console.log("\n== C) 绑定后加入先攻的纯逻辑");
{
  const baseState = { phase: "idle", round: 1, activeId: "", entries: [], updatedAt: 0 };
  const token = { id: "tok-1", type: "IMAGE", name: "测试 token", metadata: {} };
  const makeDeps = (over) => {
    const calls = { read: 0, write: 0, add: 0, entry: 0, getItems: 0 };
    const deps = {
      calls: calls,
      readInitiative: async () => { calls.read++; return JSON.parse(JSON.stringify(baseState)); },
      getItems: async (ids) => { calls.getItems++; return ids.indexOf("tok-1") >= 0 ? [token] : []; },
      getCards: async () => [],
      entryFromItem: (it, cards) => {
        calls.entry++;
        return { tokenId: it.id, name: it.name, bonus: 2, d20: 10, init: 12, tb: 0.5, hidden: false, ownerId: "" };
      },
      addEntry: (state, entry) => {
        calls.add++;
        const out = JSON.parse(JSON.stringify(state));
        out.entries = out.entries.concat([entry]);
        return out;
      },
      writeInitiative: async (state) => {
        calls.write++;
        return JSON.parse(JSON.stringify(state));
      }
    };
    return Object.assign(deps, over || {});
  };
  {
    const deps = makeDeps({
      readInitiative: async () => ({ phase: "combat", round: 2, activeId: "tok-1", entries: [
        { tokenId: "tok-1", name: "旧名", bonus: 5, d20: 17, init: 22, tb: 0.2, hidden: false, ownerId: "p" }
      ] })
    });
    const res = await B.addTokenToInitiative("tok-1", deps);
    if (res.ok && res.status === "already" && deps.calls.add === 0 && deps.calls.write === 0 &&
      deps.calls.entry === 0 && deps.calls.getItems === 0)
      ok("已在先攻：直接返回 already，不重掷、不写盘、原条目保留");
    else bad("已在先攻时仍改写了先攻：" + JSON.stringify(res));
  }
  {
    const deps = makeDeps();
    const res = await B.addTokenToInitiative("tok-1", deps);
    if (res.ok && res.status === "added" && deps.calls.read === 1 && deps.calls.entry === 1 &&
      deps.calls.add === 1 && deps.calls.write === 1 && res.state.entries.length === 1 &&
      res.state.entries[0].tokenId === "tok-1")
      ok("不在先攻：entryFromItem → addEntry → writeInitiative 顺次执行，返回 added");
    else bad("加入先攻链路不对：" + JSON.stringify({ res: res, calls: deps.calls }));
  }
  {
    const deps = makeDeps({ writeInitiative: async (state) => Object.assign({}, state, { local: true }) });
    const res = await B.addTokenToInitiative("tok-1", deps);
    if (!res.ok && /加入先攻失败/.test(res.message) && /本机/.test(res.message))
      ok("writeInitiative 返回 .local → 判失败，中文提示（写明只记在本机）");
    else bad("写失败没给中文提示：" + JSON.stringify(res));
  }
  {
    const deps = makeDeps({ writeInitiative: async () => { throw new Error("denied"); } });
    const res = await B.addTokenToInitiative("tok-1", deps);
    if (!res.ok && /加入先攻失败/.test(res.message) && /写入先攻失败/.test(res.message) && /denied/.test(res.message))
      ok("writeInitiative 抛错 → 捕获取消卡死，中文提示带原因");
    else bad("writeInitiative 抛错未处理：" + JSON.stringify(res));
  }
  {
    const deps = makeDeps({ getItems: async () => [] });
    const res = await B.addTokenToInitiative("tok-1", deps);
    if (!res.ok && /加入先攻失败/.test(res.message) && /token 已经不在了/.test(res.message))
      ok("token 不存在 → 中文失败提示");
    else bad("token 不存在提示不对：" + JSON.stringify(res));
  }
  {
    const deps = makeDeps({ addEntry: (state) => state });
    const res = await B.addTokenToInitiative("tok-1", deps);
    if (!res.ok && /先攻名单已满/.test(res.message)) ok("addEntry 没写进（名单满）→ 判失败，中文提示");
    else bad("名单没写进却报成功：" + JSON.stringify(res));
  }
  {
    const deps = makeDeps({ entryFromItem: () => { throw new Error("坏条目"); } });
    const res = await B.addTokenToInitiative("tok-1", deps);
    if (!res.ok && /生成先攻条目失败/.test(res.message)) ok("entryFromItem 抛错 → 中文失败提示");
    else bad("entryFromItem 抛错处理不对：" + JSON.stringify(res));
  }
  {
    const res = await B.addTokenToInitiative("tok-1", null);
    if (!res.ok && /先攻模块没有加载/.test(res.message)) ok("依赖缺失 → 中文失败提示（不抛错）");
    else bad("依赖缺失处理不对：" + JSON.stringify(res));
    const res2 = await B.addTokenToInitiative("", makeDeps());
    if (!res2.ok && /没有选中 token/.test(res2.message)) ok("空 tokenId → 中文失败提示");
    else bad("空 tokenId 处理不对");
  }
}

console.log("\n== D) bind.js 静态接线（join / unbind / 二次确认 / 权限 / 关闭）");
{
  if (bindJs.indexOf('params.get("join") === "1"') >= 0 && bindJs.indexOf('params.get("unbind") === "1"') >= 0)
    ok("bind.js 支持查询参数 join=1 / unbind=1");
  else bad("join=1 / unbind=1 参数解析缺失");
  if (new RegExp('import\\s*\\{[^}]*addEntry[^}]*entryFromItem[^}]*readInitiative[^}]*writeInitiative[^}]*\\}\\s*from\\s*"\\./initiative\\.js\\?v=' +
    VER.replace(/[.]/g, "\\.") + '"', "s").test(bindJs))
    ok("bind.js 从 initiative.js?v=" + VER + " 引入 readInitiative / addEntry / entryFromItem / writeInitiative");
  else bad("bind.js 没有接 initiative.js 的四个函数");
  if (bindJs.indexOf("await bindToken(itemId, cardId);") >= 0 &&
    bindJs.indexOf("addTokenToInitiative(itemId, {") > bindJs.indexOf("await bindToken(itemId, cardId);"))
    ok("join 流程：先 bindToken(itemId, cardId) 成功，再 addTokenToInitiative(itemId, …)");
  else bad("join 流程顺序不对 / 未调用 addTokenToInitiative");
  if (bindJs.indexOf("readInitiative: readInitiative") >= 0 && bindJs.indexOf("writeInitiative: writeInitiative") >= 0 &&
    bindJs.indexOf("addEntry: addEntry") >= 0 && bindJs.indexOf("entryFromItem: entryFromItem") >= 0)
    ok("加入先攻通过 bind-core.addTokenToInitiative 注入 initiative.js 的实现");
  else bad("加入先攻的实现注入缺失");
  if (bindJs.indexOf("notify(doneMsg, \"WARNING\")") >= 0 &&
    bindJs.indexOf("closeSelf();", bindJs.indexOf("notify(doneMsg")) > 0 &&
    bindJs.indexOf("已在先攻里，原条目保留") >= 0 && bindJs.indexOf("先攻条已更新") >= 0)
    ok("join 成功：notify 说明（WARNING 是 v1.7.8 之后唯一允许弹的通知级别）+ closeSelf");
  else bad("join 成功没有 notify / 关闭，或没有区分已在先攻");
  if (bindJs.indexOf("await bindToken(itemId, null);") >= 0 && bindJs.indexOf("解除绑定失败") >= 0 &&
    bindJs.indexOf("notify(failMsg, \"ERROR\")") >= 0)
    ok("解绑：二次确认后才 bindToken(itemId, null)；失败 notify ERROR 中文提示");
  else bad("解绑写盘 / 失败提示缺失");
  if (bindJs.indexOf("if (!unbindConfirm.click()) {") >= 0 && bindJs.indexOf("void doUnbind();") >= 0 &&
    bindJs.indexOf("unbindConfirm.arm()") >= 0 && bindJs.indexOf("if (unbindMode && boundId)") >= 0 &&
    bindJs.indexOf("UNBIND_CONFIRM_LABEL") >= 0 && bindJs.indexOf("setTimeout(") >= 0)
    ok("解绑二次确认：click() 第一次只置确认态；unbind=1 进入即 arm；paintUnbind 用确认文案");
  else bad("解绑二次确认接线缺失");
  if (bindJs.indexOf("window.confirm") < 0 && bindJs.indexOf("confirm(") < 0)
    ok("没有使用会阻塞测试的 window.confirm（二次点击式确认）");
  else bad("使用了 window.confirm");
  if (bindJs.indexOf("mayManageOwnedItem") >= 0 && bindJs.indexOf("这枚 token 不存在") >= 0 &&
    bindJs.indexOf("没有这个 token 的修改权限") >= 0 &&
    bindJs.indexOf("绑定失败：可能没有这个 token 的修改权限") >= 0)
    ok("token 不存在 / 无权限 → 中文报错提示（并复用 mayManageOwnedItem 权限口径）");
  else bad("token 不存在 / 无权限的报错提示缺失");
  if (commonJs.indexOf("export function mayManageOwnedItem") >= 0 &&
    commonJs.indexOf("export async function bindToken") >= 0)
    ok("common.js 的 mayManageOwnedItem / bindToken 仍存在（未改动 bindToken 语义）");
  else bad("common.js 公共函数缺失");
  if (bindJs.indexOf("await bindToken(itemId, cardId);") >= 0 && bindJs.indexOf("finally") >= 0 &&
    bindJs.indexOf("renderList();") >= 0)
    ok("绑定后重画列表（当前绑定高亮会立刻更新）");
  else bad("绑定后没有重画高亮");
  if (bindHtml.indexOf("assets/bundles/bind.js?v=" + VER) >= 0 && bindHtml.indexOf("assets/ui.css?v=" + VER) >= 0)
    ok("bind.html 引用 ?v=" + VER + " 的绑定 bundle / 样式");
  else bad("bind.html 版本引用被改");
}

console.log(fail ? "\n" + fail + " 个问题" : "\n全部通过（v3.0 C12 绑定闭环）");
process.exit(fail ? 1 : 0);
