// 3.1.1 状态挂载纯逻辑自测：固定 12 状态 / 右上角两列排版 / 圆角框 + 50% 黑底 / 嵌入菜单静态接线。
// 不启动浏览器、不依赖 OBR；node dev/test-v3.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as M from "../assets/marks-core.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let fail = 0;
const ok = (s) => console.log("  ok   " + s);
const bad = (s) => { fail++; console.log("  FAIL " + s); };
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const near = (a, b, eps = 0.02) => Math.abs(a - b) <= eps;

console.log("== 3.1 状态固定表：12 个 4E 状态（不再可配置）");
{
  const names = M.FIXED_STATUS_LABELS.map((l) => l.name);
  const want = ["目盲", "晕眩", "耳聋", "被支配", "濒死", "被擒拿", "无助", "定身", "被标记", "石化", "倒地", "移除游戏"];
  if (M.FIXED_STATUS_LABELS.length === 12 && want.every((n, i) => names[i] === n))
    ok("固定 12 状态顺序：目盲 / 晕眩 / … / 移除游戏");
  else bad("固定状态表不对：" + names.join("、"));
  if (new Set(M.FIXED_STATUS_LABELS.map((l) => l.id)).size === 12 &&
    M.FIXED_STATUS_LABELS.every((l) => /^#[0-9a-f]{6}$/i.test(l.color)))
    ok("12 个状态 id 唯一、颜色合法（同色圆角框用）");
  else bad("状态 id / 颜色异常");
  const d = M.defaultMarksConfig();
  if (d.labels.length === 12 && d.textSize === M.MARK_LAYOUT.fontSize && d.labels[0].name === "目盲")
    ok("defaultMarksConfig 返回固定 12 状态（新排版字号 " + M.MARK_LAYOUT.fontSize + "）");
  else bad("默认配置不对：" + JSON.stringify({ n: d.labels.length, ts: d.textSize }));
  d.labels[0].name = "改过";
  if (M.defaultMarksConfig().labels[0].name === "目盲") ok("defaultMarksConfig 每次返回新对象");
  else bad("defaultMarksConfig 返回共享对象");
  const c = M.normalizeMarksConfig({ textSize: 999, opacity: -1, stroke: 100, labels: [{ id: "x", name: " ", active: false }] });
  if (c.textSize === 64 && c.opacity === 0 && c.stroke === 16 && c.labels.length === 0)
    ok("旧配置 normalize 仍夹紧数值并丢弃空名（兼容但不会被读取）");
  else bad("normalize 对旧输入未夹紧/丢空名：" + JSON.stringify(c));
  if (M.activeMarkLabels({ labels: [] }).length === 12)
    ok("activeMarkLabels 永远返回固定 12 状态（忽略旧自定义/停用配置）");
  else bad("activeMarkLabels 仍受旧配置影响");
}

console.log("== 3.1.2 状态块锚定盾标：右侧=盾标最右 / 全挂最低处=盾标顶上方5px / 两列 / 50% 黑底");
{
  const cfg = M.defaultMarksConfig();
  const S = M.MARK_LAYOUT;
  /* 真机里 token.width*scale 可能只有实际 bounds 的 1/3（截图里的错位根因）；这里故意让 token.width=100，
     bounds 才是真实的 300。layoutMarkLabels 必须用 getItemBounds 的 bounds。 */
  const bounds = { center: { x: 400, y: 300 }, width: 300, height: 300, min: { x: 250, y: 150 }, max: { x: 550, y: 450 } };
  const token = { id: "tok", type: "IMAGE", position: { x: 400, y: 300 }, width: 100, height: 100, scale: { x: 1, y: 1 }, bounds };
  const short = 300;
  const inset = short * S.shieldInset;
  const shieldW = short * S.shieldWidth;
  const shieldH = shieldW * S.shieldAspect;
  const shieldRight = 550 - inset;
  const shieldTop = 450 - inset - shieldH;
  const bottomWant = shieldTop - S.shieldGap;
  const blockH = (n) => Math.ceil(n / 2) * S.boxHeight + (Math.ceil(n / 2) - 1) * S.gapY;
  const four = cfg.labels.slice(0, 4);
  const L = M.layoutMarkLabels(token, four, cfg);
  const by = Object.fromEntries(L.map((x) => [x.name, x]));
  if (L.length === 4 && near(by["目盲"].y, by["晕眩"].y) && near(by["耳聋"].y, by["被支配"].y) &&
    by["耳聋"].y > by["目盲"].y && near(by["目盲"].x, by["耳聋"].x) && near(by["晕眩"].x, by["被支配"].x))
    ok("4 个状态：两列 → 第 1 行目盲/晕眩，第 2 行耳聋/被支配；每行顶边对齐、两列中心各自延续");
  else bad("多行/列布局不对：" + JSON.stringify(L.map((x) => [x.name, x.x, x.y])));
  if (by["目盲"].x < by["晕眩"].x && near(by["晕眩"].x - by["目盲"].x, M.markColumnWidth() + M.MARK_LAYOUT.gapX))
    ok("两列：每行从左到右按固定状态顺序排，列间距 " + M.MARK_LAYOUT.gapX + "px");
  else bad("列顺序不对：" + JSON.stringify(L.map((x) => x.x)));
  if (L.every((x) => near(x.textX, x.x - x.width / 2) && near(x.textY, x.y - x.height / 2)))
    ok("TEXT 坐标 = 框中心向左上偏移半个框（中轴线居中、不再偏半格）");
  else bad("文字左上角坐标算错：" + JSON.stringify(L[0]));
  const maxRight = Math.max(...L.map((x) => x.x + x.width / 2));
  const bottom = Math.max(...L.map((x) => x.y + x.height / 2));
  if (near(maxRight, shieldRight) && near(bottom, bottomWant))
    ok("锚点用真实 bounds 的盾标：右缘 = 盾标最右（" + shieldRight + "），底边 = 盾标顶上方 " + S.shieldGap + "px（" + bottomWant.toFixed(1) + "）");
  else bad("未按盾标锚定：" + JSON.stringify({ maxRight, bottom, shieldRight, bottomWant }));
  const oldWrongRight = 400 + 100 / 2 - S.margin;
  if (!near(maxRight, oldWrongRight))
    ok("不再用 token.width*scale 的旧锚点（旧右缘 " + oldWrongRight + "，差 " + Math.round(shieldRight - oldWrongRight) + "px）— 这正是截图里既偏左又偏低的原因");
  else bad("仍在使用 token.width 的旧锚点");
  const blockLeft = Math.min(...L.map((x) => x.x - x.width / 2));
  const defRight = 250 + short * 0.06 + short * 0.16;
  if (blockLeft >= defRight + 5)
    ok("状态块左缘 " + blockLeft.toFixed(1) + " 在防御圆最右 " + defRight.toFixed(1) + " 右侧（+5px 以上），不再压住 21/19/17 防御数字");
  else bad("状态块仍压着防御圆：" + JSON.stringify({ blockLeft, defRight }));
  if (L.every((x) => x.x + x.width / 2 <= 550 && x.y - x.height / 2 >= 150))
    ok("所有框仍在 token bounds 内");
  else bad("有框超出 token bounds");
  const twelve = M.layoutMarkLabels(token, cfg.labels, cfg);
  const cols = [0, 1].map((c) => twelve.filter((x) => x.columnIndex === c));
  if (M.MARK_LAYOUT.columns === 2 && twelve.length === 12 && cols.every((a) => a.length === 6) &&
    cols.every((a) => a.every((x) => near(x.x, a[0].x) && near(x.width, a[0].width))) &&
    [0, 2, 4, 6, 8, 10].every((r) => near(twelve[r].y, twelve[r + 1].y)) &&
    [2, 4, 6, 8, 10].every((r) => twelve[r].y > twelve[r - 2].y))
    ok("12 个状态：2 列 × 6 行；每列所有框同宽、同一条中轴线；每行顶部对齐");
  else bad("12 状态两列布局不整齐：" + JSON.stringify(twelve.map((x) => [x.columnIndex, x.rowIndex, x.x, x.y])));
  if (near(Math.max(...twelve.map((x) => x.x + x.width / 2)), shieldRight) &&
    near(Math.max(...twelve.map((x) => x.y + x.height / 2)), bottomWant) &&
    near(Math.min(...twelve.map((x) => x.y - x.height / 2)), bottomWant - blockH(12)))
    ok("全挂时整块 6 行向上长：最低框底 = 盾标顶 -5px，顶边 = " + (bottomWant - blockH(12)).toFixed(1) + "（不再从 token 顶边往下排）");
  else bad("全挂块没有从盾标向上排：" + JSON.stringify(twelve.map((x) => [x.x, x.y])));
  if (twelve.every((x) => x.columns === 2) && twelve.every((x) => x.radius > 0 && x.width > x.fontSize * 2))
    ok("每个状态带固定圆角半径 / 同宽框（COL " + M.markColumnWidth() + "px）");
  else bad("圆角框参数缺失");
  const blockW = 2 * M.markColumnWidth() + M.MARK_LAYOUT.gapX;
  if (near(Math.min(...twelve.map((x) => x.x - x.width / 2)), shieldRight - blockW))
    ok("两列总宽 " + blockW + "px；右缘与盾标最右齐平，左缘 = 盾标右 - " + blockW + "px");
  else bad("两列贴盾标位置不对：" + JSON.stringify({ blockW }));
  if (twelve.every((x) => x.boxFillColor === "#000000" && x.boxFillOpacity === 0.5 && x.boxStrokeOpacity === 1))
    ok("状态框底 = 50% 不透明度黑底（#000000 / 0.5），保留同色描边与文字");
  else bad("状态框黑底/透明度不对：" + JSON.stringify(twelve[0]));
  const one = M.layoutMarkLabels(token, [cfg.labels[0]], cfg);
  if (one.length === 1 && near(one[0].x + one[0].width / 2, shieldRight) &&
    near(one[0].y + one[0].height / 2, bottomWant))
    ok("只有 1 个状态时右缘仍与盾标最右齐平、底边同一基线（向上少占几行）");
  else bad("单个状态没有贴盾标：" + JSON.stringify(one));
  const pts = M.roundedRectPoints(70, 22, 7, 24);
  if (pts.length >= 20 && pts.every((p) => p.x >= -35 - 0.01 && p.x <= 35 + 0.01 && p.y >= -11 - 0.01 && p.y <= 11 + 0.01) &&
    Math.min(...pts.map((p) => p.y)) < 0)
    ok("圆角矩形点集在 (width,height) 内闭合（CURVE 圆角框用）");
  else bad("圆角矩形点集不对：" + pts.length);
  const noDir = M.layoutMarkLabels(token, cfg.labels.map((l) => ({ ...l, dir: "left" })), cfg);
  if (noDir.every((x, i) => near(x.x, twelve[i].x) && near(x.y, twelve[i].y)))
    ok("旧 dir 字段不再影响排版（所有状态统一盾标右上方）");
  else bad("旧方向仍在影响布局");
  const rawBounds = M.layoutMarkLabels(bounds, four, cfg);
  if (rawBounds.every((x, i) => near(x.x, L[i].x) && near(x.y, L[i].y)))
    ok("layoutMarkLabels 也直接接受 getItemBounds 返回的 bounds 对象");
  else bad("直接传 bounds 与 token.bounds 结果不一致");
  const noBounds = M.layoutMarkLabels({ position: { x: 400, y: 300 }, width: 100, height: 100, scale: { x: 1, y: 1 } }, four, cfg);
  if (noBounds.length === 4 && near(noBounds[1].x + noBounds[1].width / 2, oldWrongRight))
    ok("没有 bounds 的旧调用仍有 top-right 兜底（可测 / 兼容），真实页面现在会传 bounds");
  else bad("无 bounds 兜底坏了");
}

console.log("== 3.1.3 状态标随 token 大小缩放：2×2 格 = 基准 1.0，1×1 格 = 0.5");
{
  const cfg = M.defaultMarksConfig();
  const boundsOf = (short) => ({ center: { x: 400, y: 300 }, width: short, height: short,
    min: { x: 400 - short / 2, y: 300 - short / 2 }, max: { x: 400 + short / 2, y: 300 + short / 2 } });
  const lay = (short, dpi) => M.layoutMarkLabels(boundsOf(short), cfg.labels, cfg, dpi === undefined ? 150 : dpi);
  const big = lay(300), small = lay(150), three = lay(450), huge = lay(600);
  const maxRight = (a) => Math.max(...a.map((x) => x.x + x.width / 2));
  const maxBottom = (a) => Math.max(...a.map((x) => x.y + x.height / 2));
  if (big.every((x) => x.scale === 1 && x.fontSize === 14 && x.height === 22 && x.width === 71) &&
    small.every((x) => x.scale === 0.5 && x.fontSize === 7 && x.height === 11 && x.width === 36 && x.radius === 3.5 && x.borderWidth === 0.75) &&
    three.every((x) => x.scale === 1.5 && x.fontSize === 21 && x.height === 33) &&
    huge.every((x) => x.scale === 2 && x.fontSize === 28 && x.height === 44))
    ok("同一份 layout 的缩放：2×2 格保持 14/22/71；1×1 → 7/11/36（×0.5）；3×3 → ×1.5；4×4 → ×2");
  else bad("token 大小缩放不对：" + JSON.stringify({ big: big[0], small: small[0], three: three[0], huge: huge[0] }));
  if (small.every((x) => x.columns === 2 && x.rowIndex >= 0) && near(maxBottom(small), 334.1) &&
    near(maxRight(small), 469) && near(maxBottom(big), 368.2) && near(maxRight(big), 538))
    ok("缩小时盾标锚点不变：1×1 右缘 469 / 底边 334.1（=盾标顶-2.5），2×2 右缘 538 / 底边 368.2（=盾标顶-5）");
  else bad("缩放后的盾标锚点不对：" + JSON.stringify({ sr: maxRight(small), sb: maxBottom(small), br: maxRight(big), bb: maxBottom(big) }));
  const sameBounds300 = lay(300, 300);
  if (sameBounds300.every((x) => x.scale === 0.5 && x.fontSize === 7))
    ok("getDpi 变成 300 时（同 bounds 300）按 1×1 格 → k=0.5：缩放按格数而非绝对像素");
  else bad("gridDpi 没参与缩放：" + JSON.stringify(sameBounds300[0]));
  const tiny = lay(50), mega = lay(1000);
  if (tiny.every((x) => x.scale === 0.35) && mega.every((x) => x.scale === 3))
    ok("极端尺寸夹在 0.35 ~ 3 倍（防止缩到看不见 / 大到霸屏）");
  else bad("缩放范围夹取不对：" + JSON.stringify({ t: tiny[0].scale, m: mega[0].scale }));
  if (small.every((x) => x.boxFillColor === "#000000" && x.boxFillOpacity === 0.5))
    ok("缩放后仍是 50% 黑底 / 同色描边（布局常量不随缩放走样）");
  else bad("缩放破坏黑底");
}

console.log("== 3.1 已挂集合：同时识别 3.0 旧 TEXT 和 3.1 的框 + 文字");
{
  const cfg = M.defaultMarksConfig();
  const mk = (id, labelId, tokenId, kind, type) => ({
    id, type: type || (kind === "box" ? "CURVE" : "TEXT"), attachedTo: tokenId,
    metadata: { [M.KEY_MARK_ITEM]: { v: kind ? 2 : 1, kind, tokenId, labelId } }
  });
  const items = [
    mk("1", "stun", "tok", "box"), mk("2", "stun", "tok", "text"),
    mk("3", "blind", "tok", "text"), mk("4", "blind", "tok", "box"),
    mk("5", "blind", "tok", "text"), // 重复文字
    mk("6", "stun", "other", "text"), { id: "7", type: "TEXT", attachedTo: "tok", metadata: {} }, null
  ];
  const ids = M.attachedMarkIds(items, "tok");
  if (ids.join(",") === "blind,stun") ok("attachedMarkIds 同时认 CURVE 框 + TEXT，去重后按固定顺序返回（blind,stun）");
  else bad("attachedMarkIds 不对：" + JSON.stringify(ids));
  const oldOnly = [mk("8", "deaf", "tok", undefined, "TEXT")];
  if (M.attachedMarkIds(oldOnly, "tok").join(",") === "deaf") ok("3.0 的旧 v1 纯 TEXT 仍被识别（升级不丢状态）");
  else bad("旧 v1 状态丢失");
  const show = M.labelsForAttached(cfg, ["stun", "nope", "blind"]);
  if (show.map((l) => l.id).join(",") === "blind,stun") ok("labelsForAttached 固定顺序并过滤不存在项");
  else bad("labelsForAttached 不对：" + JSON.stringify(show));
  const st = M.markStateByToken(items, "tok");
  if (st.blind && st.stun && Object.keys(st).length === 2) ok("markStateByToken 生成已挂查找表");
  else bad("markStateByToken 不对：" + JSON.stringify(st));
}

console.log("== 3.1 接线：嵌入右键菜单 / 无配置页 / 固定状态选择器");
{
  const needFiles = ["marks-picker.html", "assets/marks-picker-page.js", "assets/marks-core.js", "assets/marks.css"];
  const missing = needFiles.filter((f) => { try { return !fs.statSync(path.join(ROOT, f)).isFile(); } catch (e) { return true; } });
  if (!missing.length) ok("状态选择器 / 核心 / 样式齐全");
  else bad("缺文件：" + missing.join("、"));
  if (!fs.existsSync(path.join(ROOT, "marks.html")) && !fs.existsSync(path.join(ROOT, "assets", "marks-page.js")))
    ok("状态配置页已删除（不再跳配置界面）");
  else bad("状态配置页仍存在");
  const bg = read("assets/background.core.js"), common = read("assets/common.js"), sp = read("assets/settings-page.js");
  if (bg.includes('id: NS + "/marks-menu"') && bg.includes("embed: { url: URL_MARKS_PICKER") &&
    bg.includes("?contextmenu=true") && bg.includes("anchorElementId"))
    ok("右键『状态』注册了 OBR contextMenu.embed（Mark It 同款内嵌选择器）+ anchorElementId 兜底");
  else bad("状态嵌入式菜单接线缺失");
  if (bg.includes("label: \"状态\"") && bg.includes('every: [{ key: "type", value: "IMAGE" }]') &&
    !/marks-menu[\s\S]{0,600}?roles:\s*\[\s*"GM"/.test(bg))
    ok("状态菜单只按 IMAGE 过滤，玩家端也可见（权限在页面/onClick 判）");
  else bad("状态菜单 filter 不对");
  const picker = read("assets/marks-picker-page.js");
  if (picker.includes('params.get("contextmenu")') && picker.includes('getElementById("mp-search")') &&
    picker.includes("buildCurve") && picker.includes("buildText") && picker.includes("roundedRectPoints") &&
    picker.includes("layoutMarkLabels") && picker.includes("attachedMarkIds"))
    ok("选择器：contextmenu 嵌入模式 + 搜索 + 圆角框/文字两类 item + 固定布局");
  else bad("选择器代码缺少关键接线");
  if (!picker.includes("KEY_MARKS") && !picker.includes("room.getMetadata") && !picker.includes("normalizeMarksConfig"))
    ok("选择器不读写旧房间状态配置（固定 12 个状态）");
  else bad("选择器仍在读可编辑配置");
  const settingsHtml = read("settings.html");
  if (!settingsHtml.includes('data-pane="marks"') && !settingsHtml.includes("set-open-marks") &&
    !sp.includes("openMarksConfig"))
    ok("设置页不再有『状态挂载』配置入口 / 导入 openMarksConfig");
  else bad("设置页仍暴露状态配置");
  if (!bg.includes("WINS") || !/WINS\s*=\{[\s\S]*?\n\s*marks\s*:/.test(bg))
    ok("后台 WINS 不再注册 marks 配置窗");
  else bad("后台仍有 marks 配置窗注册");
  if (bg.includes("syncMarksScene") && bg.includes("buildMarkBoxItem") && bg.includes("kind: \"box\"") &&
    bg.includes("layout.textX") && bg.includes("roundedRectPoints"))
    ok("后台 syncMarksScene：补圆角框 / 保留旧文字 / 重排固定两列 / TEXT 用左上角坐标");
  else bad("后台状态同步 / 迁移缺少新逻辑");
  if (bg.includes('getItemBounds([String(tokenId)])') && bg.includes("Object.assign({}, token, { bounds: markBounds })") &&
    picker.includes("getItemBounds([String(t.id)])") && picker.includes("getItemBounds([tid])") &&
    picker.includes("Object.assign({}, token, { bounds: markBounds })"))
    ok("v3.1.2：background sync + picker 增删都取 OBR getItemBounds 真实 bounds（不再用 token.width*scale 当边界）");
  else bad("v3.1.2 的真实 bounds 取用没有接进 background / picker");
  if (M.MARK_LAYOUT.shieldInset === 0.04 && M.MARK_LAYOUT.shieldWidth === 0.20 &&
    M.MARK_LAYOUT.shieldAspect === 1.08 && M.MARK_LAYOUT.shieldGap === 5)
    ok("v3.1.2 盾标锚点常数：内缩 4% / 宽 20% / 高 ×1.08 / 顶上方 5px（与 barLayout 同口径）");
  else bad("盾标锚点常数不对");
  if (bg.includes("await sceneDpi()") && bg.includes("layoutMarkLabels(layoutToken, ordered, cfg, markDpi)") &&
    picker.includes("OBR.scene.grid.getDpi()") && picker.includes("layoutMarkLabels(layoutToken, labels, config, gridDpi)") &&
    bg.includes("scheduleMarksSync(); /* v3.1.3"))
    ok("v3.1.3：background（sceneDpi + grid onChange）和选择器都把 gridDpi 传入 layout，状态标随 token 格数缩放");
  else bad("v3.1.3 缩放没有把 gridDpi 接进 background / picker");
  if (bg.includes("layoutSig") && bg.includes('String(pair.text.metadata[KEY_MARK_ITEM].layoutSig || "") !== wantSig') &&
    picker.includes("layoutSig: JSON.stringify(layout)") && bg.includes("v3.1.4：token 被拖动 / 改大小时") &&
    bg.includes("OBR.scene.items.onChange(function () {") && bg.includes("scheduleMarksSync();"))
    ok("v3.1.4：scene.items.onChange 也 scheduleMarksSync（缩放/拖动重排）；layoutSig 相同就跳过写回，避免死循环");
  else bad("v3.1.4 的 token 缩放自动重排 / layoutSig 去重没有接上");
  if (bg.includes("fillColor: layout.boxFillColor") && bg.includes(".fillColor(layout.boxFillColor)") &&
    picker.includes(".fillColor(layout.boxFillColor)") && picker.includes("fillColor: layout.boxFillColor") &&
    read("assets/background.core.js").includes("fillColor: layout.boxFillColor") &&
    read("assets/background.core.js").includes(".fillColor(layout.boxFillColor)"))
    ok("后台重排 + 选择器增删都写 50% 黑底（layout.boxFillColor / boxFillOpacity，旧框会被 sync 改色）");
  else bad("v3.1.1 黑底样式没有接到 selector / background 两处现有框更新");
  if (bg.includes("v3.1") && bg.includes("marksCorePromise = import(u)") && common.includes("KEY_MARK_ITEM"))
    ok("状态后台与 common 常量对齐");
  else bad("状态模块加载 / 常量接线缺失");
  if (!sp.includes("状态配置") && !settingsHtml.includes("状态挂载"))
    ok("设置 / 状态说明已移除旧的四侧方向配置文案");
  else bad("设置页残留旧配置文案");
}

console.log(fail ? "\n" + fail + " 个问题" : "\n全部通过");
process.exit(fail ? 1 : 0);
