// 3.0 新功能纯逻辑自测：状态挂载配置 / 布局 + 接线静态检查。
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

console.log("== 3.0 状态挂载：默认配置");
{
  const d = M.defaultMarksConfig();
  if (d.labels.length === 12 && d.groups.length === 3 && d.groups.map((g) => g.name).join("/") === "状态/增益/减益")
    ok("默认 12 个中文 4E 状态 + 3 个分组（状态 / 增益 / 减益）");
  else bad("默认状态配置不对：" + JSON.stringify({ n: d.labels.length, groups: d.groups }));
  const names = d.labels.map((l) => l.name);
  if (["目盲", "晕眩", "耳聋", "被支配", "濒死", "被擒拿", "无助", "定身", "被标记", "石化", "倒地", "移除游戏"].every((n) => names.includes(n)))
    ok("默认 12 状态名称齐全");
  else bad("默认状态名称缺项：" + names.join("、"));
  d.labels[0].name = "改过了";
  if (M.defaultMarksConfig().labels[0].name !== "改过了") ok("defaultMarksConfig 每次返回新副本（不会污染默认）");
  else bad("defaultMarksConfig 返回共享对象");
}

console.log("== 3.0 状态挂载：配置归一化 / 体积");
{
  const raw = {
    textSize: 999, opacity: -1, stroke: 100,
    groups: [{ id: "g1", name: " 组一 " }, { id: "bad id", name: "" }, null, { id: "g1", name: "重复" }],
    labels: [
      { id: "a", name: " 目盲 ", dir: "weird", color: "red", active: true, group: "nope" },
      { id: "a", name: "重复", dir: "left", color: "#AABBCC", active: false, group: "g1" },
      { id: "", name: "", dir: "top" },
      null, { name: "  " }
    ]
  };
  const c = M.normalizeMarksConfig(raw);
  if (c.textSize === 64 && c.opacity === 0 && c.stroke === 16) ok("数值夹紧：font 10–64 / opacity 0–1 / stroke 0–16");
  else bad("配置数值没有夹紧：" + JSON.stringify([c.textSize, c.opacity, c.stroke]));
  if (c.groups.length === 3 && c.groups[0].name === "组一" && c.groups.every((g) => g.id))
    ok("分组去空 / 补默认名 / 去重 id");
  else bad("分组归一化不对：" + JSON.stringify(c.groups));
  if (c.labels.length === 2 && c.labels[0].name === "目盲" && c.labels[0].dir === "top" &&
    c.labels[0].color === "#ffd166" && c.labels[0].group === c.groups[0].id &&
    c.labels[1].id !== "a" && c.labels[1].color === "#aabbcc" && c.labels[1].active === false)
    ok("标签：trim / 默认方向 / 默认色 / 无效组回落第一组 / 重复 id 改名 / active=false 保留");
  else bad("标签归一化不对：" + JSON.stringify(c.labels));
  const c2 = M.normalizeMarksConfig({ groups: [], labels: [] });
  if (c2.groups.length === 3 && c2.labels.length === 0) ok("空数组按原样（没标签就是没标签；组为空补默认组）");
  else bad("空配置归一化不对：" + JSON.stringify(c2));
  const d = M.normalizeMarksConfig(null);
  if (d.labels.length === 12) ok("null 配置回退默认值");
  else bad("null 配置没有回退默认值");
  if (M.marksConfigBytes(d) > 0 && M.marksConfigBytes(d) < 4096) ok("默认配置体积 " + M.marksConfigBytes(d) + " B（< 4 KB，适合 room metadata）");
  else bad("默认配置体积异常：" + M.marksConfigBytes(d));
  if (M.activeMarkLabels({ ...d, labels: d.labels.map((l, i) => i === 0 ? { ...l, active: false } : l) }).length === 11)
    ok("activeMarkLabels 只返回启用标签");
  else bad("activeMarkLabels 没过滤停用标签");
}

console.log("== 3.0 状态挂载：方向布局 / 堆叠");
{
  const cfg = M.normalizeMarksConfig({
    textSize: 20, opacity: 0.9, stroke: 3,
    groups: [{ id: "g", name: "状态" }],
    labels: [
      { id: "t1", name: "上层", dir: "top", color: "#ffffff", active: true, group: "g" },
      { id: "t2", name: "下层", dir: "top", color: "#ffffff", active: true, group: "g" },
      { id: "b1", name: "下", dir: "bottom", color: "#ffffff", active: true, group: "g" },
      { id: "l1", name: "左", dir: "left", color: "#ffffff", active: true, group: "g" },
      { id: "r1", name: "右", dir: "right", color: "#ffffff", active: true, group: "g" }
    ]
  });
  const token = { id: "tok", type: "IMAGE", position: { x: 300, y: 200 }, width: 100, height: 80, scale: { x: 2, y: 2 } };
  const L = M.layoutMarkLabels(token, cfg.labels, cfg);
  const by = Object.fromEntries(L.map((x) => [x.id, x]));
  if (by.t1.y < 200 && by.t2.y < by.t1.y && by.t1.x === 300 && by.b1.y > 200 && by.l1.x < 300 && by.r1.x > 300)
    ok("四侧位置正确：top 在 token 上方向上堆叠 / bottom 向下 / left / right 在左右外侧");
  else bad("布局方向不对：" + JSON.stringify(by));
  if (by.t1.width >= 32 && by.t1.height >= 20 && by.t1.fontSize === 20 && by.t1.stroke === 3 && by.t1.opacity === 0.9)
    ok("字号 / 描边 / 透明度 / 宽度进入布局结果");
  else bad("布局样式字段缺失：" + JSON.stringify(by.t1));
  const L2 = M.layoutMarkLabels({ ...token, scale: { x: 1, y: 1 } }, [cfg.labels[0]], cfg);
  if (L2[0].y > by.t1.y) ok("token 缩放（scale）参与边缘距离计算");
  else bad("token scale 未参与布局");
  const withInactive = M.layoutMarkLabels(token, cfg.labels, cfg);
  if (withInactive.length === 5) ok("layoutMarkLabels 按传入标签逐一生成位置");
  else bad("布局条数不对：" + withInactive.length);
}

console.log("== 3.0 状态挂载：已挂集合");
{
  const cfg = M.normalizeMarksConfig({
    groups: [{ id: "g", name: "状态" }],
    labels: [
      { id: "a", name: "甲", dir: "top", active: true, group: "g" },
      { id: "b", name: "乙", dir: "top", active: false, group: "g" },
      { id: "c", name: "丙", dir: "bottom", active: true, group: "g" }
    ]
  });
  const mk = (id, labelId, tokenId) => ({
    id, type: "TEXT", attachedTo: tokenId,
    metadata: { [M.KEY_MARK_ITEM]: { v: 1, tokenId, labelId } }
  });
  const items = [mk("1", "c", "tok"), mk("2", "a", "tok"), mk("3", "c", "tok"), mk("4", "a", "other"),
    { id: "5", type: "TEXT", attachedTo: "tok", metadata: {} }, null];
  const ids = M.attachedMarkIds(items, "tok");
  if (ids.join(",") === "c,a") ok("attachedMarkIds 只认该 token 的 MARK_TEXT，按出现顺序去重");
  else bad("attachedMarkIds 不对：" + JSON.stringify(ids));
  const show = M.labelsForAttached(cfg, ["b", "c", "a"]);
  if (show.map((l) => l.id).join(",") === "a,c") ok("labelsForAttached 按配置顺序排列，并过滤停用标签");
  else bad("labelsForAttached 不对：" + JSON.stringify(show.map((l) => l.id)));
  const st = M.markStateByToken(items, "tok");
  if (st.c === true && st.a === true && Object.keys(st).length === 2) ok("markStateByToken 生成已挂查找表");
  else bad("markStateByToken 不对：" + JSON.stringify(st));
}

console.log("== 3.0 接线：文件 / 菜单 / 频道 / 配置");
{
  const files = ["marks.html", "marks-picker.html", "assets/marks-page.js", "assets/marks-picker-page.js",
    "assets/marks-core.js", "assets/marks.css"];
  const missing = files.filter((f) => { try { return !fs.statSync(path.join(ROOT, f)).isFile(); } catch (e) { return true; } });
  if (!missing.length) ok("状态挂载页面和资源齐全");
  else bad("缺文件：" + missing.join("、"));
  const bg = read("assets/background.core.js"), common = read("assets/common.js");
  for (const [name, s] of [["background", bg], ["common", common]]) {
    if (s.includes('"/marks"') || s.includes('"/marks-window"') || s.includes("KEY_MARKS = NS")) ok(name + " 有状态挂载常量");
    else bad(name + " 缺状态挂载常量");
  }
  if (bg.includes('label: "状态"') && bg.includes('every: [{ key: "type", value: "IMAGE" }]') && bg.includes("onMarksMenuClick"))
    ok("右键菜单「状态」只按 type=IMAGE 过滤，权限在 onClick 里判断");
  else bad("右键菜单「状态」接线缺失或用了 metadata filter");
  if (bg.includes("attachedTo") && bg.includes('layer = "TEXT"') && bg.includes("KEY_MARK_ITEM") && bg.includes("scheduleMarksSync"))
    ok("TEXT item 挂载 + 配置变化重排接线齐全");
  else bad("TEXT item 挂载 / 重排缺失");
  if (bg.includes("CH_OPEN_MARKS") && bg.includes("CH_MARKS_CHANGED") && bg.includes("CH_DIAG_GET") && bg.includes("CH_DIAG_DATA"))
    ok("3.0 状态 / 诊断频道齐全");
  else bad("3.0 频道缺失");
  if (bg.includes("LOG_RING") && bg.includes("LOG_RING_MAX = 200") && bg.includes("buildDiagSnapshot"))
    ok("后台环形日志 200 条 + 诊断快照");
  else bad("环形日志 / 诊断快照缺失");
  const settings = read("settings.html"), sp = read("assets/settings-page.js");
  if (settings.includes("set-open-marks") && settings.includes("room-clean-legacy") &&
    settings.includes("diag-copy") && settings.includes("diag-download"))
    ok("设置页接入状态配置入口 / 旧残留清理 / 诊断导出");
  else bad("设置页 3.0 区块不全");
  if (sp.includes("cleanupLegacyRoomData") && sp.includes("collectDiagnosticReport") && sp.includes("openMarksConfig"))
    ok("settings-page 调用 common.js 的 3.0 能力（不直接写房间）");
  else bad("settings-page 未接 3.0 能力");
}

console.log(fail ? "\n" + fail + " 个问题" : "\n全部通过");
process.exit(fail ? 1 : 0);
