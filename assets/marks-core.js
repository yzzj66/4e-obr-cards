// 3.0：状态挂载（Marked! 式 token 标签）的纯逻辑。
// ---------------------------------------------------------------------------
// 这个文件不 import OBR / DOM，Node 自测可直接 import：
//   · 配置 schema：{ v:1, textSize, opacity, stroke, groups:[…], labels:[…] }
//   · 默认中文 4E 状态；标签按 Top / Bottom / Left / Right 在 token 四侧堆叠。
//   · 挂到 token 上的实际载体是场景 TEXT item（metadata 归 KEY_MARK_ITEM），
//     本文件只决定「文字 / 颜色 / 位置 / 尺寸」，不碰场景读写。
// 配置放 room metadata（KEY_MARKS），体积要小；默认 12 个标签约 1.5 KB。

/** 与 common.js / background.core.js 的 NS 一致（纯模块，不能 import common）。 */
export const MARKS_NS = "com.4enext-owlbear";
export const KEY_MARKS = MARKS_NS + "/marks";
export const KEY_MARK_ITEM = MARKS_NS + "/mark";
export const KEY_INIT_BONUS = MARKS_NS + "/init-bonus";
export const MARKS_DIRECTIONS = ["top", "bottom", "left", "right"];
export const MARKS_DIRECTION_LABELS = { top: "上", bottom: "下", left: "左", right: "右" };
/** 配置 / 渲染边界（卡面上的字不能无限大，颜色不外链）。 */
export const MARKS_LIMITS = { textSize: [10, 64], stroke: [0, 16], opacity: [0, 1], groups: 8, labels: 80, name: 24 };

const DEFAULT_GROUPS = [
  { id: "conditions", name: "状态" },
  { id: "buffs", name: "增益" },
  { id: "debuffs", name: "减益" }
];
const DEFAULT_LABELS = [
  ["blind", "目盲", "top", "#ffd166"],
  ["stun", "晕眩", "top", "#f4a261"],
  ["deaf", "耳聋", "top", "#b8c0cc"],
  ["dominated", "被支配", "top", "#c792ea"],
  ["dying", "濒死", "top", "#ff5d5d"],
  ["grabbed", "被擒拿", "bottom", "#f78c6c"],
  ["helpless", "无助", "bottom", "#e0af68"],
  ["immobilized", "定身", "bottom", "#7aa2f7"],
  ["marked", "被标记", "top", "#ff8a65"],
  ["petrified", "石化", "top", "#9aa5b1"],
  ["prone", "倒地", "bottom", "#ffd166"],
  ["removed", "移除游戏", "bottom", "#d4d4d4"]
];

function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
function num(v, d) { return typeof v === "number" && isFinite(v) ? v : d; }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function str(v, n) {
  const s = v == null ? "" : String(v).trim();
  return s.length > n ? s.slice(0, n) : s;
}
function clone(v) { return JSON.parse(JSON.stringify(v)); }
function hexColor(v, d) {
  const s = typeof v === "string" ? v.trim() : "";
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : d;
}
function goodId(v) { return /^[A-Za-z0-9_.:-]{1,48}$/.test(String(v || "")); }

/** 默认配置（每次返回新对象，调用方可以放心改）。 */
export function defaultMarksConfig() {
  return {
    v: 1,
    textSize: 20,
    opacity: 0.9,
    stroke: 3,
    groups: clone(DEFAULT_GROUPS),
    labels: DEFAULT_LABELS.map(function (r) {
      return { id: r[0], name: r[1], dir: r[2], color: r[3], active: true, group: "conditions" };
    })
  };
}

/**
 * 归一化配置：读坏了不抛错；空 → 默认值；保留自定义组/标签但夹紧数值、去重 id、丢弃空名。
 * `{}` / `null` 都返回默认配置（第一次进房间没有配置时用它）。
 */
export function normalizeMarksConfig(raw) {
  const base = defaultMarksConfig();
  if (!isObj(raw)) return base;
  const out = {
    v: 1,
    textSize: Math.round(clamp(num(raw.textSize, base.textSize), MARKS_LIMITS.textSize[0], MARKS_LIMITS.textSize[1])),
    opacity: clamp(num(raw.opacity, base.opacity), MARKS_LIMITS.opacity[0], MARKS_LIMITS.opacity[1]),
    stroke: clamp(num(raw.stroke, base.stroke), MARKS_LIMITS.stroke[0], MARKS_LIMITS.stroke[1]),
    groups: [],
    labels: []
  };
  const seenGroup = {};
  const rawGroups = Array.isArray(raw.groups) ? raw.groups : [];
  for (const g of rawGroups) {
    if (!isObj(g)) continue;
    let id = goodId(g.id) ? String(g.id) : "g" + (out.groups.length + 1);
    if (seenGroup[id]) id = id + "_" + (out.groups.length + 1);
    seenGroup[id] = true;
    const name = str(g.name, MARKS_LIMITS.name) || "分组 " + (out.groups.length + 1);
    out.groups.push({ id: id, name: name });
    if (out.groups.length >= MARKS_LIMITS.groups) break;
  }
  if (!out.groups.length) out.groups = clone(DEFAULT_GROUPS);
  const groupIds = out.groups.map(function (g) { return g.id; });
  const seenLabel = {};
  const rawLabels = Array.isArray(raw.labels) ? raw.labels : [];
  for (const l of rawLabels) {
    if (!isObj(l)) continue;
    const name = str(l.name, MARKS_LIMITS.name);
    if (!name) continue;
    let id = goodId(l.id) ? String(l.id) : "mark" + (out.labels.length + 1);
    if (seenLabel[id]) id = id + "_" + (out.labels.length + 1);
    seenLabel[id] = true;
    const dir = MARKS_DIRECTIONS.indexOf(String(l.dir)) >= 0 ? String(l.dir) : "top";
    const group = groupIds.indexOf(String(l.group)) >= 0 ? String(l.group) : groupIds[0];
    out.labels.push({
      id: id,
      name: name,
      dir: dir,
      color: hexColor(l.color, "#ffd166"),
      active: l.active !== false,
      group: group
    });
    if (out.labels.length >= MARKS_LIMITS.labels) break;
  }
  return out;
}

/** 配置体积（写入前给 UI 看）：UTF-8 字节。 */
export function marksConfigBytes(cfg) {
  try {
    return new TextEncoder().encode(JSON.stringify(cfg)).length;
  } catch (e) {
    return JSON.stringify(cfg || {}).length;
  }
}

/** 按配置顺序拿 active 标签；不存在/停用的 id 丢掉。 */
export function activeMarkLabels(cfg) {
  const c = normalizeMarksConfig(cfg);
  return c.labels.filter(function (l) { return l.active; });
}

/**
 * 计算挂在某个 token 上的一组标签的文字块位置（场景绝对坐标）。
 * token 形状：{ position:{x,y}, width, height, scale:{x,y} }（OBR IMAGE item）。
 * labels：要显示在 token 上的标签（通常按 cfg.labels 顺序传入；只传已挂上的）。
 * cfg：归一化后的配置。
 * 返回：[{ id, name, color, direction, x, y, width, height, fontSize, stroke, opacity }]
 * 其中 x/y 是 TEXT item 的中心（OBR 文字位置按中心）。
 */
export function layoutMarkLabels(token, labels, cfg) {
  const c = normalizeMarksConfig(cfg);
  const list = (Array.isArray(labels) ? labels : []).filter(function (l) {
    return l && typeof l === "object" && l.name;
  }).map(function (l, i) {
    return {
      id: l.id == null ? String(i) : String(l.id),
      name: str(l.name, MARKS_LIMITS.name) || "?",
      dir: MARKS_DIRECTIONS.indexOf(l.dir) >= 0 ? l.dir : "top",
      color: hexColor(l.color, "#ffd166")
    };
  });
  const pos = token && isObj(token.position) ? token.position : {};
  const sc = token && isObj(token.scale) ? token.scale : {};
  const cx = num(pos.x, 0);
  const cy = num(pos.y, 0);
  const tw = Math.max(1, Math.abs(num(token && token.width, 100) * num(sc.x, 1)));
  const th = Math.max(1, Math.abs(num(token && token.height, 100) * num(sc.y, 1)));
  const f = c.textSize;
  const lineH = Math.max(1, Math.ceil(f * 1.4));
  const gap = Math.max(2, Math.round(f * 0.28));
  const byDir = { top: [], bottom: [], left: [], right: [] };
  for (const l of list) byDir[l.dir].push(l);
  const out = [];
  function widthFor(name) {
    // 中文按近似 1.05 个字宽，英文数字窄一点；留 12px 内边距。
    let w = 0;
    for (const ch of String(name)) w += ch.charCodeAt(0) > 255 ? 1.05 : 0.62;
    return Math.max(32, Math.ceil(w * f) + 12);
  }
  for (const l of list) {
    const same = byDir[l.dir];
    const i = same.indexOf(l);
    const w = widthFor(l.name);
    let x = cx;
    let y = cy;
    if (l.dir === "top") {
      y = cy - th / 2 - gap - lineH / 2 - i * (lineH + gap);
    } else if (l.dir === "bottom") {
      y = cy + th / 2 + gap + lineH / 2 + i * (lineH + gap);
    } else if (l.dir === "left") {
      x = cx - tw / 2 - gap - w / 2;
      y = cy + (i - (same.length - 1) / 2) * (lineH + gap);
    } else {
      x = cx + tw / 2 + gap + w / 2;
      y = cy + (i - (same.length - 1) / 2) * (lineH + gap);
    }
    out.push({
      id: l.id, name: l.name, color: l.color, direction: l.dir,
      x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100,
      width: w, height: lineH,
      fontSize: f, stroke: c.stroke, opacity: c.opacity
    });
  }
  return out;
}

/** 从场景 items 里读某 token 已挂的标签 id（按出现顺序去重；metadata 必须带 KEY_MARK_ITEM）。 */
export function attachedMarkIds(items, tokenId) {
  const out = [];
  const seen = {};
  for (const it of Array.isArray(items) ? items : []) {
    if (!it || it.type !== "TEXT" || it.attachedTo !== tokenId) continue;
    const m = it.metadata ? it.metadata[KEY_MARK_ITEM] : null;
    if (!isObj(m) || String(m.tokenId || "") !== String(tokenId)) continue;
    const id = String(m.labelId || "");
    if (!id || seen[id]) continue;
    seen[id] = true;
    out.push(id);
  }
  return out;
}

/** 把「当前已挂的 id 集」映射成布局输入：只留 cfg 中仍 active 的标签，按配置顺序。 */
export function labelsForAttached(cfg, attachedIds) {
  const c = normalizeMarksConfig(cfg);
  const has = {};
  for (const id of Array.isArray(attachedIds) ? attachedIds : []) has[String(id)] = true;
  return c.labels.filter(function (l) { return l.active && has[l.id]; });
}

/** 选择器用的状态：{ labelId: true }（多选里只要有任何一枚有，可按需在外层决定）。 */
export function markStateByToken(items, tokenId) {
  const out = {};
  for (const id of attachedMarkIds(items, tokenId)) out[id] = true;
  return out;
}
