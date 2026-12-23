// 3.1：token 状态标签的固定集合与排版（纯函数，无 OBR / DOM，可在 Node 直测）。
// ---------------------------------------------------------------------------
// 3.0 的「状态配置」太重且默认方向会把标签撒到四周；3.1 按真机反馈改为：
//   · 固定的 12 个 4E 状态（不再读写 room metadata 配置、不再有配置页）；
//   · v3.1.2：用 OBR getItemBounds 的真实 bounds，整块锚在 **AC 盾标**上：右缘 = 盾标最右，
//     全挂时的最低框底边 = 盾标顶上方 5px；最多 2 列、向上长；同一行各列顶部对齐、
//     同一列每个标签都围绕该列的竖直中轴线居中；
//   · v3.1.3：状态标整体随 token 大小缩放（2×2 格 = 1.0 基准，1×1 = 0.5）。
//   · 每个状态 = 1 个同色圆角框（CURVE，50% 透明黑底）+ 1 个同色文字（TEXT），两者都 attachedTo token。
//
// 坐标约定（来自 Owlbear SDK）：CURVE 的 position 是点集中心；TEXT 的 position 是
// 文字框的左上角。所以 layoutMarkLabels 同时返回框中心 (x/y) 和文字左上角 (textX/textY)，
// 两者都以同一列中心为基准（旧版把文字也按中心放，导致对齐偏了半格）。
//
// 旧版 v1 的纯 TEXT 标签仍可被 attachedMarkIds 识别；background 的迁移会把缺的框补上。

/** 与 common.js / background.core.js 的 NS 一致（纯模块，不能 import common）。 */
export const MARKS_NS = "com.4enext-owlbear";
export const KEY_MARKS = MARKS_NS + "/marks";
export const KEY_MARK_ITEM = MARKS_NS + "/mark";
export const KEY_INIT_BONUS = MARKS_NS + "/init-bonus";
/** 3.1 标签 item 的 metadata 版本；v1（3.0）没有 kind 字段，迁移时会被补框。 */
export const MARK_ITEM_VERSION = 2;
/** 4e 状态固定为这 12 个，顺序和配色也是固定展示契约。 */
export const FIXED_STATUS_LABELS = [
  { id: "blind", name: "目盲", color: "#ffd166" },
  { id: "stun", name: "晕眩", color: "#f4a261" },
  { id: "deaf", name: "耳聋", color: "#b8c0cc" },
  { id: "dominated", name: "被支配", color: "#c792ea" },
  { id: "dying", name: "濒死", color: "#ff5d5d" },
  { id: "grabbed", name: "被擒拿", color: "#f78c6c" },
  { id: "helpless", name: "无助", color: "#e0af68" },
  { id: "immobilized", name: "定身", color: "#7aa2f7" },
  { id: "marked", name: "被标记", color: "#ff8a65" },
  { id: "petrified", name: "石化", color: "#9aa5b1" },
  { id: "prone", name: "倒地", color: "#ffd166" },
  { id: "removed", name: "移除游戏", color: "#d4d4d4" }
];
/** 固定排版参数（基准场景单位，按 2×2 格 token = 1.0 缩放）。v3.1.3：随 token 大小缩放；
 *  两列、锚 AC 盾标（右侧=盾标最右，最低处=盾标顶-5）；盾标几何与 background 的 barLayout
 *  完全同口径：宽 20% 短边、高 1.08×宽、内缩 4%。 */
export const MARK_LAYOUT = Object.freeze({
  columns: 2, fontSize: 14, boxHeight: 22, gapX: 4, gapY: 4, margin: 4,
  radius: 7, borderWidth: 1.5, boxFillColor: "#000000", boxFillOpacity: 0.5, boxStrokeOpacity: 1,
  shieldInset: 0.04, shieldWidth: 0.20, shieldAspect: 1.08, shieldGap: 5,
  /* v3.1.3：以 2×2 格 token（short/dpi = 2）为 1.0；1×1 → 0.5，3×3 → 1.5。极端尺寸夹在 0.35~3 倍。 */
  referenceCells: 2, minScale: 0.35, maxScale: 3,
  textOpacity: 1, zBox: 19990, zText: 20000
});

/* 旧 3.0 API 兼容字段（配置页已删；mark-page 不再读取 KEY_MARKS 配置）。
 * 保留归一化函数是为了让旧的记录/测试可平滑过渡，并且所有输入仍被夹到合法值。 */
export const MARKS_DIRECTIONS = ["top", "bottom", "left", "right"];
export const MARKS_DIRECTION_LABELS = { top: "上", bottom: "下", left: "左", right: "右" };
export const MARKS_LIMITS = { textSize: [10, 64], stroke: [0, 16], opacity: [0, 1], groups: 8, labels: 80, name: 24 };

function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
function num(v, d) { return typeof v === "number" && isFinite(v) ? v : d; }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function str(v, n) {
  const s = v == null ? "" : String(v).trim();
  return s.length > n ? s.slice(0, n) : s;
}
function hexColor(v, d) {
  const s = typeof v === "string" ? v.trim() : "";
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : d;
}

/** 默认配置只是固定状态表的包装（3.1 不再提供可编辑配置页）。 */
export function defaultMarksConfig() {
  return {
    v: 2, textSize: MARK_LAYOUT.fontSize, opacity: 1, stroke: 0,
    groups: [{ id: "conditions", name: "状态" }],
    labels: FIXED_STATUS_LABELS.map(function (l) {
      return { id: l.id, name: l.name, color: l.color, dir: "top", active: true, group: "conditions" };
    })
  };
}

/** 归一化（只为旧配置/旧测试兼容）；不会把自定义项写回 room，固定集合以 FIXED_STATUS_LABELS 为准。 */
export function normalizeMarksConfig(raw) {
  const base = defaultMarksConfig();
  if (!isObj(raw)) return base;
  const out = Object.assign({}, base);
  out.textSize = Math.round(clamp(num(raw.textSize, base.textSize), MARKS_LIMITS.textSize[0], MARKS_LIMITS.textSize[1]));
  out.opacity = clamp(num(raw.opacity, base.opacity), MARKS_LIMITS.opacity[0], MARKS_LIMITS.opacity[1]);
  out.stroke = clamp(num(raw.stroke, base.stroke), MARKS_LIMITS.stroke[0], MARKS_LIMITS.stroke[1]);
  if (Array.isArray(raw.groups) && raw.groups.length) {
    const gs = [];
    for (const g of raw.groups) {
      if (!isObj(g) || !str(g.id, 48)) continue;
      gs.push({ id: str(g.id, 48), name: str(g.name, 24) || "状态" });
      if (gs.length >= MARKS_LIMITS.groups) break;
    }
    if (gs.length) out.groups = gs;
  }
  if (Array.isArray(raw.labels)) {
    const ids = new Set(out.groups.map(function (g) { return g.id; }));
    const ls = [];
    for (const l of raw.labels) {
      if (!isObj(l)) continue;
      const name = str(l.name, MARKS_LIMITS.name);
      if (!name) continue;
      ls.push({
        id: str(l.id, 48) || "m" + (ls.length + 1), name: name,
        color: hexColor(l.color, "#ffd166"),
        dir: MARKS_DIRECTIONS.indexOf(String(l.dir)) >= 0 ? String(l.dir) : "top",
        active: l.active !== false, group: ids.has(String(l.group)) ? String(l.group) : out.groups[0].id
      });
      if (ls.length >= MARKS_LIMITS.labels) break;
    }
    out.labels = ls;
  }
  return out;
}

export function marksConfigBytes(cfg) {
  try { return new TextEncoder().encode(JSON.stringify(cfg)).length; }
  catch (e) { return JSON.stringify(cfg || {}).length; }
}

/** 固定顺序的已启用标签（3.1 永远返回 FIXED_STATUS_LABELS，不看 room metadata）。 */
export function activeMarkLabels(cfg) {
  void cfg;
  return defaultMarksConfig().labels.filter(function (l) { return l.active; });
}

/** 固定状态表；用于选择器。 */
export function fixedStatusLabels() {
  return FIXED_STATUS_LABELS.map(function (l) { return { id: l.id, name: l.name, color: l.color }; });
}

function charWidth(ch, f) { return ch.charCodeAt(0) > 255 ? f * 1.05 : f * 0.62; }
function textWidth(name, f) {
  let w = 0;
  for (const ch of String(name)) w += charWidth(ch, f);
  return w;
}

/**
 * 固定两列方案的总列宽：取所有 12 个固定状态里最宽的文字，给文字留左右 6px 内边距。
 * 用全量标签（不是当前已挂的）计算 → 增减状态不会让整块左右跳。
 * scale 默认 1（2×2 格 token 的基准）；v3.1.3 随 token 大小传入。
 */
export function markColumnWidth(scale) {
  const k = typeof scale === "number" && isFinite(scale) && scale > 0 ? scale : 1;
  let max = 0;
  for (const l of FIXED_STATUS_LABELS) max = Math.max(max, textWidth(l.name, MARK_LAYOUT.fontSize));
  const base = Math.max(40, Math.ceil(max) + 12);
  return Math.max(12, Math.round(base * k));
}

/** 圆角矩形折线点（以中心为原点）。CURVE item 的 position 放在矩形中心。 */
export function roundedRectPoints(width, height, radius, segments) {
  const w = Math.max(0, Number(width) || 0);
  const h = Math.max(0, Number(height) || 0);
  const r = Math.max(0, Math.min(Number(radius) || 0, Math.min(w, h) / 2));
  const perArc = Math.max(2, Math.round((segments || 24) / 4));
  const x0 = -w / 2, y0 = -h / 2;
  const pts = [];
  function arc(cx, cy, a0, a1) {
    for (let i = 0; i <= perArc; i++) {
      const a = a0 + (a1 - a0) * (i / perArc);
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
  }
  arc(x0 + r, y0 + r, Math.PI, Math.PI * 1.5);
  arc(x0 + w - r, y0 + r, -Math.PI / 2, 0);
  arc(x0 + w - r, y0 + h - r, 0, Math.PI / 2);
  arc(x0 + r, y0 + h - r, Math.PI / 2, Math.PI);
  return pts;
}

/**
 * 计算挂在 token 上的状态的固定排版（v3.1.3）。
 *   · 锚点 = AC 盾标：bounds 是 OBR getItemBounds 返回的真实 bounds（caller 挂在 token.bounds /
 *     token.__markBounds 或直接传 bounds）。盾标右 = max.x - 短边*4%，盾标顶 = max.y - 短边*4% - 短边*20%*1.08；
 *     状态块右缘 = 盾标右，**底边 = 盾标顶 - 5px**；行数多时向上长，而不是从 token 顶边往下排。
 *   · 用 bounds 而不是 token.width*scale：真机中两者可差 3 倍，旧法会让块偏左、偏低并压住防御数字。
 *   · 无 bounds 的旧调用兜底：token.position±width*scale/2 的右上角。
 *   · 传入 gridDpi（OBR scene.grid.getDpi()，省略按 150 基准）→ sizeScale = (短边/dpi)/2，
 *     夹在 0.35~3：2×2 格 = 1.0（v3.1.2 原大小），1×1 格 = 0.5；字 / 框 / 列宽 / 间距 / 圆角 /
 *     描边 / 盾标上方 5px 的间隙都按同一因子缩放。
 *   · FIXED_STATUS_LABELS 的顺序 rows 填充、最多 2 列；
 *   · 第 cols 列：列宽 markColumnWidth()，列中心 = blockLeft + c*(colW+gapX)+colW/2；
 *   · 同一行的框顶边对齐；同一列所有文字/框的几何中心都在该列中心的竖直线上。
 * 返回（按固定状态顺序）：
 *   { id, name, color, x, y（框中心，也是文字框中心）, textX, textY（TEXT 左上角）,
 *     width, height, fontSize, radius, borderWidth, boxFillColor, boxFillOpacity, boxStrokeOpacity }
 */
export function layoutMarkLabels(token, labels, cfg, gridDpi) {
  void cfg;
  const raw = Array.isArray(labels) ? labels.filter(function (l) { return l && typeof l === "object"; }) : [];
  const byId = {};
  for (const l of raw) if (l.id != null) byId[String(l.id)] = l;
  /* 强制固定顺序，既保证两列的阅读顺序不受调用方顺序影响，也拒绝已删除的状态。 */
  const list = FIXED_STATUS_LABELS.filter(function (d) { return byId[d.id]; }).map(function (d) {
    const got = byId[d.id];
    return { id: d.id, name: d.name, color: d.color };
  });
  if (!list.length) return [];
  /* v3.1.2：优先使用 OBR getItemBounds 返回的真实 bounds（token.bounds 或 token.__markBounds），
     也可以直接把 bounds 对象传进来。旧 token.width*scale 仅作没有 bounds 时的兜底。 */
  const boundsObj = function (o) {
    if (!isObj(o)) return null;
    if (isObj(o.center) && (typeof o.width === "number" || typeof o.height === "number")) return o;
    if (isObj(o.bounds) && isObj(o.bounds.center)) return o.bounds;
    if (isObj(o.__markBounds) && isObj(o.__markBounds.center)) return o.__markBounds;
    return null;
  }(token);
  const pos = token && isObj(token.position) ? token.position : {};
  const sc = token && isObj(token.scale) ? token.scale : {};
  const bc = boundsObj && isObj(boundsObj.center) ? boundsObj.center : null;
  const cx = bc ? num(bc.x, 0) : num(pos.x, 0);
  const cy = bc ? num(bc.y, 0) : num(pos.y, 0);
  const bw = boundsObj ? Math.abs(num(boundsObj.width, 0)) : 0;
  const bh = boundsObj ? Math.abs(num(boundsObj.height, 0)) : 0;
  const tw = bw > 0 ? bw : Math.max(1, Math.abs(num(token && token.width, 100) * num(sc.x, 1)));
  const th = bh > 0 ? bh : Math.max(1, Math.abs(num(token && token.height, 100) * num(sc.y, 1)));
  const S = MARK_LAYOUT;
  const short = Math.min(tw, th);
  /* v3.1.3：随 token 大小缩放。OBR 的 getDpi() 是一格多少场景单位；short/dpi = token 占几格。
   * 以 2×2 格为基准 1.0（作者：大小 2 的正好，大小 1 的太大），1×1 = 0.5。 */
  const dpi = typeof gridDpi === "number" && isFinite(gridDpi) && gridDpi > 0 ? gridDpi : 150;
  const sizeScale = clamp((short / dpi) / S.referenceCells, S.minScale, S.maxScale);
  const r2 = (v) => Math.round(v * 100) / 100;
  const fontSize = r2(S.fontSize * sizeScale);
  const boxH = r2(S.boxHeight * sizeScale);
  const gapX = r2(S.gapX * sizeScale);
  const gapY = r2(S.gapY * sizeScale);
  const radius = r2(S.radius * sizeScale);
  const borderWidth = r2(S.borderWidth * sizeScale);
  const colW = markColumnWidth(sizeScale);
  const cols = Math.max(1, Math.min(S.columns, list.length));
  const blockW = cols * colW + (cols - 1) * gapX;
  const rows = Math.ceil(list.length / cols);
  const blockH = rows * boxH + (rows - 1) * gapY;
  let right, top;
  if (boundsObj) {
    const inset = short * S.shieldInset;
    const shieldH = short * S.shieldWidth * S.shieldAspect;
    right = cx + tw / 2 - inset;
    const shieldTop = cy + th / 2 - inset - shieldH;
    top = shieldTop - S.shieldGap * sizeScale - blockH; /* 底边 = 盾标顶 -5×k，框从底边向上长 */
  } else {
    right = cx + tw / 2 - S.margin;
    top = cy - th / 2 + S.margin;
  }
  const left = right - blockW;
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const centerX = left + col * (colW + gapX) + colW / 2;
    const centerY = top + row * (boxH + gapY) + boxH / 2;
    out.push({
      id: list[i].id, name: list[i].name, color: list[i].color,
      x: Math.round(centerX * 100) / 100, y: Math.round(centerY * 100) / 100,
      textX: Math.round((centerX - colW / 2) * 100) / 100,
      textY: Math.round((centerY - boxH / 2) * 100) / 100,
      width: colW, height: boxH,
      fontSize: fontSize, radius: radius, borderWidth: borderWidth, scale: r2(sizeScale),
      boxFillColor: S.boxFillColor, boxFillOpacity: S.boxFillOpacity, boxStrokeOpacity: S.boxStrokeOpacity,
      columns: cols, columnIndex: col, rowIndex: row
    });
  }
  return out;
}

/** 读某 token 的已挂状态 id（v1 TEXT 与 v2 CURVE/TEXT 都认；每个标签只算一次，返回固定顺序）。 */
export function attachedMarkIds(items, tokenId) {
  const found = {};
  for (const it of Array.isArray(items) ? items : []) {
    if (!it || it.type !== "TEXT" && it.type !== "CURVE") continue;
    if (String(it.attachedTo || "") !== String(tokenId)) continue;
    const m = it.metadata ? it.metadata[KEY_MARK_ITEM] : null;
    if (!isObj(m) || String(m.tokenId || "") !== String(tokenId)) continue;
    const id = String(m.labelId || "");
    if (!id) continue;
    found[id] = true;
  }
  return FIXED_STATUS_LABELS.filter(function (d) { return found[d.id]; }).map(function (d) { return d.id; });
}

/** 已挂 id 集 → 固定顺序的标签数组（不认 room 配置里自定义/已停用的项）。 */
export function labelsForAttached(cfg, attachedIds) {
  void cfg;
  const has = {};
  for (const id of Array.isArray(attachedIds) ? attachedIds : []) has[String(id)] = true;
  return FIXED_STATUS_LABELS.filter(function (d) { return has[d.id]; }).map(function (d) {
    return { id: d.id, name: d.name, color: d.color };
  });
}

export function markStateByToken(items, tokenId) {
  const out = {};
  for (const id of attachedMarkIds(items, tokenId)) out[id] = true;
  return out;
}
