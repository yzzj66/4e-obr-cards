/* 4eNEXT to owlbear · background 分段：传送门（由 dev/build-background.mjs 按文件名顺序拼接；不要直接加载本段） */
/* =====================================================================
 * v2.5.8：传送门（核心）
 *   GM 拖动画圆建门 → 同 tag 互联；玩家拖动自己 token 进门 → 目的地选择 →
 *   六边形螺旋落点 + 原生 WALL 避让；传送后 700ms 抑制重复触发。
 * 数据：metadata com.4enext-owlbear/portal = { name, tag, radius, showName, visible, locked }
 * ===================================================================== */
function portalMeta(raw) {
  var m = raw && typeof raw === "object" ? raw : {};
  var radius = typeof m.radius === "number" && isFinite(m.radius) ? Math.round(m.radius) : 70;
  radius = Math.max(PORTAL_MIN_RADIUS, Math.min(4000, radius));
  var name = typeof m.name === "string" && m.name.trim() ? m.name.trim().slice(0, 40) : "传送门";
  var tag = typeof m.tag === "string" && m.tag.trim() ? m.tag.trim().slice(0, 40) : name;
  return {
    name: name,
    tag: tag,
    radius: radius,
    showName: m.showName !== false,
    visible: m.visible !== false,
    locked: m.locked !== false
  };
}
function portalOf(item) {
  if (!item || !item.metadata || !item.metadata[KEY_PORTAL]) return null;
  var p = portalMeta(item.metadata[KEY_PORTAL]);
  p.itemId = item.id;
  p.center = { x: item.position.x, y: item.position.y };
  return p;
}
function portalListOf(items) {
  var out = [];
  for (var i = 0; i < (items || []).length; i++) {
    var p = portalOf(items[i]);
    if (p) out.push(p);
  }
  return out;
}
function portalDestinations(portals, sourceId) {
  var src = null;
  for (var i = 0; i < portals.length; i++) if (portals[i].itemId === sourceId) src = portals[i];
  if (!src) return [];
  return portals.filter(function (p) { return p.itemId !== sourceId && p.tag === src.tag; });
}
function portalTokenRadius(item, sceneDpi) {
  var dpi = typeof sceneDpi === "number" && sceneDpi > 0 ? sceneDpi : 150;
  var w = item && typeof item.width === "number" && isFinite(item.width) && item.width > 0 ? item.width : 0;
  var h = item && typeof item.height === "number" && isFinite(item.height) && item.height > 0 ? item.height : 0;
  var sx = item && item.scale && typeof item.scale.x === "number" && isFinite(item.scale.x) ? Math.abs(item.scale.x) : 1;
  var sy = item && item.scale && typeof item.scale.y === "number" && isFinite(item.scale.y) ? Math.abs(item.scale.y) : 1;
  var r = (w > 0 || h > 0) ? Math.max(w * sx, h * sy) / 2 : dpi / 2; /* 1 格半径兜底 */
  /* clamp 到 [0.5 格, 5 格] */
  return Math.max(dpi / 2, Math.min(dpi * 5, r || dpi / 2));
}
function portalXfPoint(item, p) {
  var sx = item.scale && typeof item.scale.x === "number" ? item.scale.x : 1;
  var sy = item.scale && typeof item.scale.y === "number" ? item.scale.y : 1;
  var rot = typeof item.rotation === "number" ? item.rotation : 0;
  var x = p.x * sx, y = p.y * sy;
  var c = Math.cos(rot), sn = Math.sin(rot);
  return { x: (item.position ? item.position.x : 0) + x * c - y * sn, y: (item.position ? item.position.y : 0) + x * sn + y * c };
}
function portalWallSegments(items) {
  var segs = [];
  for (var i = 0; i < (items || []).length; i++) {
    var it = items[i];
    if (!it || it.type !== "WALL") continue;
    var pts = Array.isArray(it.points) ? it.points : null;
    if (pts && pts.length >= 2) {
      for (var j = 0; j < pts.length - 1; j++) segs.push({ a: portalXfPoint(it, pts[j]), b: portalXfPoint(it, pts[j + 1]) });
      if (it.closed && pts.length > 2) segs.push({ a: portalXfPoint(it, pts[pts.length - 1]), b: portalXfPoint(it, pts[0]) });
    } else if (it.startPosition && it.endPosition) {
      segs.push({ a: portalXfPoint(it, it.startPosition), b: portalXfPoint(it, it.endPosition) });
    }
  }
  return segs;
}
function portalPointSegDist(p, a, b) {
  var vx = b.x - a.x, vy = b.y - a.y;
  var wx = p.x - a.x, wy = p.y - a.y;
  var len2 = vx * vx + vy * vy;
  var t = len2 > 0 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / len2)) : 0;
  var dx = p.x - (a.x + vx * t), dy = p.y - (a.y + vy * t);
  return Math.sqrt(dx * dx + dy * dy);
}
function portalPointSafe(p, radius, walls) {
  for (var i = 0; i < walls.length; i++) {
    if (portalPointSegDist(p, walls[i].a, walls[i].b) < radius + PORTAL_WALL_PADDING) return false;
  }
  return true;
}
function portalSegIntersect(p1, p2, p3, p4) {
  var d1x = p2.x - p1.x, d1y = p2.y - p1.y;
  var d2x = p4.x - p3.x, d2y = p4.y - p3.y;
  var den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < 1e-9) return false;
  var t = ((p3.x - p1.x) * d2y - (p3.y - p1.y) * d2x) / den;
  var u = ((p3.x - p1.x) * d1y - (p3.y - p1.y) * d1x) / den;
  /* 忽略门中心恰在墙上的起点相交（t≈0），否则门贴墙时永远找不到落点。 */
  return t > 1e-6 && t <= 1 && u >= 0 && u <= 1;
}
/** 从门中心到落点的路径不得穿墙（token 半径 + padding 容差由点安全负责，这里检测实际相交）。 */
function portalPathSafe(center, p, walls) {
  for (var i = 0; i < walls.length; i++) {
    if (portalSegIntersect(center, p, walls[i].a, walls[i].b)) return false;
  }
  return true;
}
/** 六边形螺旋（轴向坐标）：相邻落点距离 = spacing，保证多选 token 不重叠。 */
function portalHexSpiral(count, spacing) {
  var n = Math.max(0, Math.round(count));
  var sp = Math.max(1, spacing);
  if (!n) return [];
  var out = [];
  var maxRing = Math.ceil(Math.sqrt(n)) + 3;
  for (var ring = 0; ring <= maxRing && out.length < n; ring++) {
    for (var q = -ring; q <= ring && out.length < n; q++) {
      for (var r = Math.max(-ring, -q - ring); r <= Math.min(ring, -q + ring) && out.length < n; r++) {
        if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) !== ring) continue;
        out.push({ x: sp * (q + r / 2), y: sp * (r * Math.sqrt(3) / 2) });
      }
    }
  }
  return out.slice(0, n);
}
/**
 * 为多枚 token 在目的地中心附近找落点：六边形螺旋 + 墙避让（距离 ≥ token 半径 + 8）。
 * 返回 positions 数组（与 radii 同序）；找不到安全点返回 null。
 */
function portalPlanTeleport(center, radii, walls) {
  var list = Array.isArray(radii) && radii.length ? radii : [5];
  var maxR = 0;
  for (var i = 0; i < list.length; i++) maxR = Math.max(maxR, list[i]);
  var spacing = 2 * maxR + PORTAL_WALL_PADDING;
  var candidates = portalHexSpiral(Math.max(24, list.length * 12), spacing).slice();
  /* 先内圈后外圈（螺旋本身由近到远，这里再显式按距离排序兜底）。 */
  candidates.sort(function (a, b) { return (a.x * a.x + a.y * a.y) - (b.x * b.x + b.y * b.y); });
  var positions = [];
  var used = {};
  var candLog = 0;
  for (var k = 0; k < list.length; k++) {
    var found = null;
    for (var c = 0; c < candidates.length; c++) {
      if (used[c]) continue;
      var p = { x: center.x + candidates[c].x, y: center.y + candidates[c].y };
      var reject = "";
      if (!portalPointSafe(p, list[k], walls)) reject = "wall-hit";
      else if (!portalPathSafe(center, p, walls)) reject = "wall-cross";
      if (candLog < 12) {
        pageLog("info", "portal cand i=" + candLog + " reject=" + (reject || "ok"));
        candLog++;
      }
      if (reject) continue;
      used[c] = true;
      found = p;
      candLog = 12; /* 首个合法点后不再刷候选日志 */
      break;
    }
    if (!found) return null;
    positions.push(found);
  }
  return positions;
}
function portalSuppressed(now, until) { return until > now; }

var portalPreviewId = null;
var portalDragStart = null;
var portalGestureSeq = 0;
var portalGestureId = 0;
var portalFinishedGesture = 0;
var portalDetectTimer = null;
var portalBaseline = {};
var portalBaselineReady = false;
var portalSuppressUntil = 0;
var portalDestOpen = false;
var portalDestOpening = false;
var portalDestLastKey = "";
var portalDestLastAt = 0;
var portalOldDestId = NS + "/portal-dest-pop";
var portalKnown = {};
var portalLifecycleReady = false;
var portalRadiusInflight = {};
var portalTeleportLanded = {};
var portalWritingIds = {};
var portalSkipLogAt = 0;
/** v2.5.8：GM 拖缩放手柄 → 把 item.scale 反算回 metadata.radius（只 GM 写，inflight 防自触发循环）。 */
async function portalScaleRadiusSync(all) {
  var role = "";
  try { role = await OBR.player.getRole(); } catch (e) { role = ""; }
  if (role !== "GM") return 0;
  var dpi = await portalSceneDpi();
  var wrote = 0;
  for (var i = 0; i < (all || []).length; i++) {
    var it = all[i];
    if (!it || !it.metadata || !it.metadata[KEY_PORTAL]) continue;
    var meta = portalMeta(it.metadata[KEY_PORTAL]);
    var expected = portalScaleFor(meta.radius, dpi);
    var sx = it.scale && typeof it.scale.x === "number" ? Math.abs(it.scale.x) : expected;
    var sy = it.scale && typeof it.scale.y === "number" ? Math.abs(it.scale.y) : sx;
    var denom = expected > 0 ? expected : 1;
    if (Math.abs(sx - expected) / denom <= 0.01 && Math.abs(sy - expected) / denom <= 0.01) continue;
    var newR = portalRadiusFromScale({ x: sx, y: sy }, dpi);
    if (newR === meta.radius) continue;
    if (portalRadiusInflight[it.id] === newR) continue;
    portalRadiusInflight[it.id] = newR;
    try {
      await OBR.scene.items.updateItems([it.id], function (drafts) {
        for (var d = 0; d < drafts.length; d++) {
          if (!drafts[d].metadata || typeof drafts[d].metadata !== "object") drafts[d].metadata = {};
          drafts[d].metadata[KEY_PORTAL] = portalMeta(Object.assign({}, meta, { radius: newR }));
        }
      });
      wrote++;
      pageLog("info", "portal radius sync scale=" + sx.toFixed(4) + "," + sy.toFixed(4) + " → r=" + newR + " dpi=" + dpi);
    } catch (e) {
      pageLog("err", "portal radius sync 失败：" + errText(e));
    } finally {
      setTimeout(function () { delete portalRadiusInflight[it.id]; }, 500);
    }
  }
  return wrote;
}

/** v2.5.8 诊断：对比已知传送门 id 集合，打印 added / removed / hidden，区分「被删」还是「没画出来」。 */
function portalLifecycleSync(all) {
  var current = {};
  var count = 0;
  for (var i = 0; i < (all || []).length; i++) {
    var it = all[i];
    if (!it || !it.metadata || !it.metadata[KEY_PORTAL]) continue;
    current[it.id] = { visible: it.visible !== false, name: it.metadata[KEY_PORTAL].name || "" };
    count++;
  }
  if (!portalLifecycleReady) {
    portalLifecycleReady = true;
    portalKnown = current;
    pageLog("info", "portal lifecycle seed n=" + count);
    return;
  }
  for (var id in current) {
    if (!Object.prototype.hasOwnProperty.call(current, id)) continue;
    if (!portalKnown[id]) pageLog("info", "portal added id=" + id + " name=" + current[id].name);
    else if (portalKnown[id].visible && !current[id].visible) pageLog("info", "portal hidden id=" + id);
    else if (!portalKnown[id].visible && current[id].visible) pageLog("info", "portal shown id=" + id);
  }
  for (var oldId in portalKnown) {
    if (!Object.prototype.hasOwnProperty.call(portalKnown, oldId)) continue;
    if (!current[oldId]) pageLog("info", "portal removed id=" + oldId + " name=" + portalKnown[oldId].name);
  }
  portalKnown = current;
}

var portalDpiCache = 0;
async function portalSceneDpi() {
  if (portalDpiCache > 0) return portalDpiCache;
  var dpi = 150;
  try {
    if (OBR.scene && OBR.scene.grid && typeof OBR.scene.grid.getDpi === "function") {
      var got = await OBR.scene.grid.getDpi();
      if (typeof got === "number" && got > 0) dpi = got;
    }
  } catch (e) { dpi = 150; }
  portalDpiCache = dpi;
  return dpi;
}
/** 渲染直径 D = width × (sceneDpi / image.dpi) × scale；width=image.dpi=256 ⇒ scale = 2r / sceneDpi。 */
function portalScaleFor(radius, dpi) {
  var d = typeof dpi === "number" && dpi > 0 ? dpi : 150;
  return (2 * Math.max(PORTAL_MIN_RADIUS, radius)) / d;
}
/** 反向换算：sceneDpi × scale / 2；x/y 不一致时取 **min**（避免非等比缩放把触发范围放大），clamp 16..4000。 */
function portalRadiusFromScale(scale, dpi) {
  var d = typeof dpi === "number" && dpi > 0 ? dpi : 150;
  var sx = scale && typeof scale.x === "number" && isFinite(scale.x) ? Math.abs(scale.x) : 0;
  var sy = scale && typeof scale.y === "number" && isFinite(scale.y) ? Math.abs(scale.y) : sx;
  var sMin = sx > 0 && sy > 0 ? Math.min(sx, sy) : Math.max(sx, sy);
  if (!(sMin > 0)) return PORTAL_MIN_RADIUS;
  return Math.max(PORTAL_MIN_RADIUS, Math.min(4000, Math.round(d * sMin / 2)));
}
async function portalImageItem(center, radius, meta, isPreview) {
  var dpi = await portalSceneDpi();
  var cx = Number(center && center.x);
  var cy = Number(center && center.y);
  if (!isFinite(cx)) cx = 0;
  if (!isFinite(cy)) cy = 0;
  var scale = portalScaleFor(radius, dpi);
  var item = buildImage(
    { width: 150, height: 150, url: PORTAL_ICON_URL, mime: "image/png" },
    { dpi: 150, offset: { x: 75, y: 75 } }
  )
    .position({ x: cx, y: cy })
    .scale({ x: scale, y: scale })
    .layer("PROP")
    .name("传送门")
    .locked(true)
    .visible(meta ? meta.visible !== false : true)
    .metadata(isPreview ? { [PORTAL_PREVIEW_TAG]: true } : { [KEY_PORTAL]: portalMeta(meta) })
    .build();
  pageLog("info", "portal item dpi=" + dpi + " r=" + Math.round(radius) + " scale=" + scale.toFixed(4) + " center=" + cx + "," + cy);
  return item;
}
async function portalClearPreviewResidue(reason) {
  try {
    if (!OBR.scene || !OBR.scene.local || typeof OBR.scene.local.getItems !== "function") return 0;
    var items = await OBR.scene.local.getItems();
    var ids = [];
    for (var i = 0; i < (items || []).length; i++) {
      var it = items[i];
      if (it && it.metadata && it.metadata[PORTAL_PREVIEW_TAG]) ids.push(it.id);
    }
    if (!ids.length) return 0;
    await OBR.scene.local.deleteItems(ids);
    portalPreviewId = null;
    pageLog("info", "preview 残留清理 " + ids.length + " 项" + (reason ? "（" + reason + "）" : ""));
    return ids.length;
  } catch (e) {
    pageLog("err", "preview 残留清理失败：" + errText(e));
    return 0;
  }
}
async function portalPreviewStart(center) {
  center = { x: Number(center && center.x) || 0, y: Number(center && center.y) || 0 };
  try {
    if (!OBR.scene || !OBR.scene.local || typeof buildImage !== "function") return;
    await portalClearPreviewResidue("start");
    await portalPreviewClear();
    var item = await portalImageItem(center, PORTAL_MIN_RADIUS, { visible: true }, true);
    item.metadata = { [PORTAL_PREVIEW_TAG]: true };
    item.visible = true;
    await OBR.scene.local.addItems([item]);
    portalPreviewId = item.id;
    pageLog("info", "preview add ok");
  } catch (e) { pageLog("err", "preview add fail：" + errText(e)); }
}
async function portalPreviewUpdate(center, radius) {
  if (!portalPreviewId) return;
  center = { x: Number(center && center.x) || 0, y: Number(center && center.y) || 0 };
  try {
    var dpi = await portalSceneDpi();
    var scale = portalScaleFor(radius, dpi);
    await OBR.scene.local.updateItems([portalPreviewId], function (drafts) {
      for (var i = 0; i < drafts.length; i++) {
        drafts[i].position = { x: center.x, y: center.y };
        drafts[i].scale = { x: scale, y: scale };
      }
    });
    var now = Date.now();
    if (now - portalPreviewLogAt > 250) {
      portalPreviewLogAt = now;
      pageLog("info", "preview update ok r=" + Math.round(radius));
    }
  } catch (e) { pageLog("err", "preview update fail：" + errText(e)); }
}
async function portalPreviewClear() {
  if (!portalPreviewId) return;
  var id = portalPreviewId;
  portalPreviewId = null;
  try { await OBR.scene.local.deleteItems([id]); pageLog("info", "preview remove ok"); }
  catch (e) { pageLog("err", "preview remove fail：" + errText(e)); }
  await portalClearPreviewResidue("clear");
}
async function portalCreate(center, radius, opts) {
  var role = "";
  try { role = await OBR.player.getRole(); } catch (e) { role = ""; }
  if (role !== "GM") { notify("只有城主能创建传送门", "WARNING"); return null; }
  var rr = Number(radius);
  if (!isFinite(rr) || rr < PORTAL_MIN_RADIUS) return null;
  var o = opts && typeof opts === "object" ? opts : {};
  var meta = portalMeta({
    name: o.name || "传送门", tag: o.tag || o.name || "传送门", radius: Math.round(rr),
    showName: true, visible: true, locked: false
  });
  var item = await portalImageItem(center, meta.radius, meta, false);
  try {
    await OBR.scene.items.addItems([item]);
    pageLog("info", "传送门已创建：" + item.id + " r=" + meta.radius);
    try {
      var now = await OBR.scene.items.getItems([item.id]);
      var got = now && now[0] ? now[0] : null;
      pageLog("info", "portal verify id=" + item.id + " exists=" + !!got +
        " visible=" + (got && got.visible) + " layer=" + (got && got.layer) +
        " scale=" + (got && got.scale ? JSON.stringify(got.scale) : "?") +
        " pos=" + (got && got.position ? (got.position.x + "," + got.position.y) : "?"));
    } catch (eVerify) {
      pageLog("err", "portal verify 失败：" + errText(eVerify));
    }
    return item;
  } catch (e) {
    stepFail("创建传送门", e);
    return null;
  }
}
var portalDragMoveLogAt = 0;
var portalPreviewLogAt = 0;

async function logPortalActiveState(where) {
  try {
    var t = typeof OBR.tool.getActiveTool === "function" ? await OBR.tool.getActiveTool() : "?";
    var m = typeof OBR.tool.getActiveToolMode === "function" ? await OBR.tool.getActiveToolMode() : "?";
    pageLog("info", "传送门 " + where + " getActiveTool=" + t + " getActiveToolMode=" + m);
  } catch (e) {
    pageLog("err", "传送门 " + where + " 读取 active 状态失败：" + errText(e));
  }
}

async function portalDragBegin(event) {
  var target = event && event.target;
  if (target && target.metadata && target.metadata[KEY_PORTAL]) { portalDragStart = null; return; }
  var p = event && event.pointerPosition;
  pageLog("info", "传送门 dragStart p=" + (p ? p.x + "," + p.y : "无") + " target=" + (target ? "有" : "无"));
  if (!p) return;
  portalGestureId = ++portalGestureSeq;
  portalDragStart = { x: p.x, y: p.y, gesture: portalGestureId };
  pageLog("info", "传送门 gesture=" + portalGestureId + " begin");
  await portalPreviewStart(portalDragStart);
}
async function portalDragUpdate(event) {
  if (!portalDragStart) return;
  var p = event && event.pointerPosition;
  if (!p) return;
  var r = Math.hypot(p.x - portalDragStart.x, p.y - portalDragStart.y);
  var now = Date.now();
  if (now - portalDragMoveLogAt > 250) {
    portalDragMoveLogAt = now;
    pageLog("info", "传送门 dragMove r=" + Math.round(r));
  }
  await portalPreviewUpdate(portalDragStart, r);
}
async function portalDragFinish(event) {
  if (!portalDragStart) { pageLog("info", "preview skip（已处理）"); return; }
  var gesture = portalDragStart.gesture || portalGestureId;
  if (gesture === portalFinishedGesture) { pageLog("info", "preview skip（已处理）"); return; }
  portalFinishedGesture = gesture;
  var center = { x: portalDragStart.x, y: portalDragStart.y };
  portalDragStart = null;
  var p = event && event.pointerPosition;
  await portalPreviewClear();
  if (!p) { pageLog("info", "传送门 dragEnd p=无 → 忽略"); return; }
  var radius = Math.hypot(p.x - center.x, p.y - center.y);
  if (radius < PORTAL_MIN_RADIUS) {
    pageLog("info", "传送门 dragEnd r=" + Math.round(radius) + " → 太小忽略（<" + PORTAL_MIN_RADIUS + "）");
    return;
  }
  pageLog("info", "传送门 dragEnd r=" + Math.round(radius) + " → create");
  var created = await portalCreate(center, radius);
  if (created) pageLog("info", "portal create gesture=" + gesture + " id=" + created.id);
  await portalClearPreviewResidue("create");
}
async function portalDragCancel() {
  portalDragStart = null;
  await portalPreviewClear();
}

async function registerPortalTool() {
  if (!OBR.tool || typeof OBR.tool.create !== "function") return;
  var role = "";
  try { role = await OBR.player.getRole(); } catch (e) { role = ""; }
  /* Full Suite 同款：tool / mode **只在 GM 时注册**；玩家只走拖动进门 + 目的地选择。 */
  if (role !== "GM") {
    pageLog("info", "传送门工具不注册：role=" + role + "（仅 GM）");
    return;
  }

  var portalMode = {
    id: TOOL_PORTAL_MODE_ID,
    icons: [{ icon: TOOL_PORTAL_ICON_URL, label: "画传送门（拖动定半径，松手创建）", filter: { activeTools: [TOOL_PORTAL_ID] } }],
    cursors: [{ cursor: "crosshair" }],
    onActivate: function () { pageLog("info", "传送门 mode 已激活"); },
    onToolDragStart: async function (_ctx, event) { await portalDragBegin(event); },
    onToolDragMove: async function (_ctx, event) { await portalDragUpdate(event); },
    onToolDragEnd: async function (_ctx, event) { await portalDragFinish(event); },
    onToolDragCancel: async function () { await portalDragCancel(); },
    onDeactivate: async function () { await portalDragCancel(); },
    /* 兜底：若宿主的 drag 事件不触发，用 down/move/up 走同一套（凭 portalDragStart 去重）。 */
    onToolDown: async function (_ctx, event) {
      pageLog("info", "传送门 toolDown");
      if (portalDragStart) return;
      await portalDragBegin(event);
    },
    onToolMove: async function (_ctx, event) {
      if (!portalDragStart) return;
      await portalDragUpdate(event);
    },
    onToolUp: async function (_ctx, event) {
      pageLog("info", "传送门 toolUp");
      await portalDragFinish(event);
    }
  };

  /* 顺序：先 tool（defaultMode 必须已存在才允许建 mode），再 mode。 */
  await registerOneTool({
    id: TOOL_PORTAL_ID,
    icons: [{ icon: TOOL_PORTAL_ICON_URL, label: "4eNEXT to owlbear：传送门（GM 拖动画圆）", filter: { roles: ["GM"] } }],
    defaultMode: TOOL_PORTAL_MODE_ID,
    onClick: async function () {
      pageLog("info", "传送门工具点击 role=GM → activateTool");
      try { await OBR.tool.activateTool(TOOL_PORTAL_ID); } catch (e) { pageLog("err", "传送门 activateTool 失败：" + errText(e)); }
      setTimeout(function () {
        try {
          var ret = OBR.tool.activateMode(TOOL_PORTAL_ID, TOOL_PORTAL_MODE_ID);
          if (ret && typeof ret.catch === "function") ret.catch(function (e2) { pageLog("err", "传送门 mode 激活失败：" + errText(e2)); });
          pageLog("info", "传送门 mode 激活 → " + TOOL_PORTAL_MODE_ID);
        } catch (e) { pageLog("err", "传送门 mode 激活失败：" + errText(e)); }
        setTimeout(function () { void logPortalActiveState("点击后"); }, 250);
      }, 80);
      return false;
    }
  });
  pageLog("info", "传送门 tool 创建 ✓");

  if (typeof OBR.tool.createMode !== "function") return;
  try {
    await OBR.tool.createMode(portalMode);
    pageLog("info", "传送门 mode 创建 ✓");
  } catch (e) {
    pageLog("err", "传送门 mode 创建失败：" + errText(e));
    try { await OBR.tool.removeMode(TOOL_PORTAL_MODE_ID); } catch (e2) {  }
    try { await OBR.tool.createMode(portalMode); pageLog("info", "传送门 mode 创建 ✓（重试）"); }
    catch (e3) { pageLog("err", "传送门 mode 创建失败（重试后）：" + errText(e3)); return; }
  }

  /* v2.5.8：成对创建 mode（tool 下第二个 mode）。 */
  try {
    await OBR.tool.createMode({
      id: TOOL_PORTAL_PAIR_MODE_ID,
      icons: [{ icon: TOOL_PORTAL_ICON_URL, label: "成对创建传送门（点两处）", filter: { activeTools: [TOOL_PORTAL_ID] } }],
      cursors: [{ cursor: "crosshair" }],
      onToolClick: async function (_ctx, event) {
        var p = event && event.pointerPosition;
        if (!p) return false;
        if (!portalPairFirst) {
          portalPairFirst = { x: p.x, y: p.y };
          pageLog("info", "portal pair first=" + p.x + "," + p.y);
          await portalPairPreview(portalPairFirst, portalPairFirst);
          return false;
        }
        var first = { x: portalPairFirst.x, y: portalPairFirst.y };
        portalPairFirst = null;
        await portalPairCreate(first, { x: p.x, y: p.y });
        return false;
      },
      onToolMove: async function (_ctx, event) {
        if (!portalPairFirst) return;
        var p = event && event.pointerPosition;
        if (p) await portalPairPreview(portalPairFirst, p);
      },
      onToolDragCancel: async function () { await portalPairClear(); },
      onDeactivate: async function () { await portalPairClear(); },
      onKeyDown: async function (_ctx, event) { if (event && event.key === "Escape") await portalPairClear(); }
    });
    pageLog("info", "传送门 pair mode 创建 ✓");
  } catch (ePair) {
    pageLog("err", "传送门 pair mode 创建失败：" + errText(ePair));
  }

  /* 已激活的 tool 可能还没切 mode：显式切一次并打印当前 active 状态。 */
  try {
    var active = typeof OBR.tool.getActiveTool === "function" ? await OBR.tool.getActiveTool() : "";
    if (active === TOOL_PORTAL_ID && typeof OBR.tool.activateMode === "function") {
      await OBR.tool.activateMode(TOOL_PORTAL_ID, TOOL_PORTAL_MODE_ID);
      pageLog("info", "传送门 mode 激活 → " + TOOL_PORTAL_MODE_ID);
    }
    void logPortalActiveState("注册后");
  } catch (e4) {
    pageLog("err", "传送门 mode 激活失败：" + errText(e4));
  }
}
var portalEditItemId = "";
async function syncPortalEditFromSelection() {
  var role = "";
  try { role = await OBR.player.getRole(); } catch (e) { role = ""; }
  if (role !== "GM") return;
  var sel = [];
  try { sel = (await OBR.player.getSelection()) || []; } catch (e2) { sel = []; }

  /* v2.5.8 修复：打开 popover 后选区会变成「无」（焦点变化），不能当成取消选中去关窗，
   * 否则用户看到一闪。空选中 / 多选 / 选中非门 → 都保持现有编辑窗。 */
  if (sel.length === 0) {
    if (portalEditItemId) pageLog("info", "传送门 编辑窗保持（选中 0 项）");
    return;
  }
  if (sel.length > 1) {
    if (portalEditItemId) pageLog("info", "传送门 编辑窗保持（多选 " + sel.length + " 项）");
    return;
  }
  var id = sel[0];
  if (portalEditItemId === id) return; /* 同一枚已开 */
  var it = null;
  try {
    var items = await OBR.scene.items.getItems([id]);
    it = items && items[0] ? items[0] : null;
  } catch (e4) { it = null; }
  if (!it || !it.metadata || !it.metadata[KEY_PORTAL]) {
    if (portalEditItemId) pageLog("info", "传送门 编辑窗保持（选中不是门）");
    return;
  }
  var old = portalEditItemId;
  portalEditItemId = id;
  if (old) {
    pageLog("info", "传送门 编辑窗切换 " + old + "→" + id);
    try { await OBR.popover.close(ID_PORTAL_EDIT); } catch (e5) {  }
  } else {
    pageLog("info", "传送门 选中 → 打开编辑 " + id);
  }
  await openPortalEdit(id);
}

/** 编辑窗自己关闭（取消 / ✕ / 保存）→ 清记录，允许下次再点同一门重开。 */
async function onPortalEditClosed(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  if (!data || data.closedByUser !== true) return;
  portalEditItemId = "";
  pageLog("info", "传送门 编辑窗关闭（用户关闭）");
  try { await OBR.popover.close(ID_PORTAL_EDIT); } catch (e) {  }
}

async function openPortalEdit(itemId) {
  if (!itemId) return false;
  try {
    /* v2.5.8：编辑窗接进通用窗口框架（可拖动 / 位置记忆 / 视口 reclamp）。
     * URL 带 ?item=<id>；同一 popover id 重复打开会原地更新，不会重开。 */
    await openWin("portalEdit", URL_PORTAL_EDIT + "?item=" + encodeURIComponent(itemId));
    return true;
  } catch (e) {
    stepFail("打开传送门编辑窗", e);
    return false;
  }
}
async function onPortalSave(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  var itemId = data && typeof data.itemId === "string" ? data.itemId : "";
  if (!itemId) return;
  var role = "";
  try { role = await OBR.player.getRole(); } catch (e) { role = ""; }
  if (role !== "GM") { notify("只有城主能编辑传送门", "WARNING"); return; }
  var meta = portalMeta(data.portal || data);
  try {
    var saveDpi = await portalSceneDpi();
    await OBR.scene.items.updateItems([itemId], function (drafts) {
      for (var i = 0; i < drafts.length; i++) {
        if (!drafts[i].metadata || typeof drafts[i].metadata !== "object") drafts[i].metadata = {};
        var oldMeta = drafts[i].metadata[KEY_PORTAL] ? portalMeta(drafts[i].metadata[KEY_PORTAL]) : null;
        /* v2.5.8：半径不再由表单决定 —— 以当前 item.scale 反算（scale 缺失才退回旧 metadata.radius）。 */
        var r = drafts[i].scale
          ? portalRadiusFromScale(drafts[i].scale, saveDpi)
          : (oldMeta ? oldMeta.radius : meta.radius);
        var finalMeta = portalMeta(Object.assign({}, meta, { radius: r }));
        drafts[i].metadata[KEY_PORTAL] = finalMeta;
        drafts[i].visible = finalMeta.visible !== false;
        drafts[i].scale = { x: portalScaleFor(r, saveDpi), y: portalScaleFor(r, saveDpi) };
      }
    });
    pageLog("info", "传送门已保存：" + itemId);
    portalEditItemId = "";
    try { await OBR.popover.close(ID_PORTAL_EDIT); } catch (e2) {  }
  } catch (e3) {
    notify("保存传送门失败：" + errText(e3), "ERROR");
  }
}
/** v2.5.8：传送时临时绕过 Dynamic Fog / Smoke 等插件的穿墙校验：
 * 快照并剥离 token 上的雾效 metadata、隐藏 token 与其 attachment，写位置后逐字恢复。失败不阻塞传送。 */
function portalFogMetaKey(key, val) {
  var k = String(key || "").toLowerCase();
  if (k.indexOf("smoke") >= 0 || k.indexOf("spectre") >= 0 || k.indexOf("specter") >= 0 ||
    k.indexOf("battle-system") >= 0 || k.indexOf("dynamic-fog") >= 0 || k.indexOf("dynamicfog") >= 0) return true;
  if (val && typeof val === "object" && !Array.isArray(val)) {
    if ("attenuationRadius" in val || "sourceRadius" in val || "visionRange" in val ||
      "lightRadius" in val || "wallBlocks" in val) return true;
  }
  return false;
}
async function moveTokensWithFogBypass(tokens, byId) {
  var ids = (tokens || []).map(function (t) { return t.id; }).filter(Boolean);
  if (!ids.length) return { ext: 0, att: 0, hidTokens: 0 };
  var snapMeta = {}; /* tokenId -> {key:value} */
  var ext = 0;
  for (var i = 0; i < tokens.length; i++) {
    var tk = tokens[i];
    var removed = {};
    var md = tk.metadata && typeof tk.metadata === "object" ? tk.metadata : {};
    for (var key in md) {
      if (!Object.prototype.hasOwnProperty.call(md, key)) continue;
      if (portalFogMetaKey(key, md[key])) { removed[key] = md[key]; ext++; }
    }
    if (Object.keys(removed).length) snapMeta[tk.id] = removed;
  }
  var attSnap = []; /* {api,id,visible} */
  var attCount = 0;
  var apis = [];
  try { if (OBR.scene && OBR.scene.items && typeof OBR.scene.items.getItemAttachments === "function") apis.push(OBR.scene.items); } catch (eA) {  }
  try { if (OBR.scene && OBR.scene.local && typeof OBR.scene.local.getItemAttachments === "function") apis.push(OBR.scene.local); } catch (eB) {  }
  for (var ai = 0; ai < apis.length; ai++) {
    try {
      var atts = await apis[ai].getItemAttachments(ids);
      for (var aj = 0; aj < (atts || []).length; aj++) {
        var at = atts[aj];
        if (!at || !at.id) continue;
        attSnap.push({ api: apis[ai], id: at.id, visible: at.visible !== false });
        attCount++;
      }
    } catch (eAtt) { pageLog("info", "portal bypass warn attachment read：" + errText(eAtt)); }
  }
  var tokenVisible = {};
  for (var tv = 0; tv < tokens.length; tv++) tokenVisible[tokens[tv].id] = tokens[tv].visible !== false;

  if (!ext && !attCount) {
    /* 没有雾效插件痕迹：不隐藏任何东西，只写位置。 */
    await OBR.scene.items.updateItems(ids, function (drafts) {
      for (var d0 = 0; d0 < drafts.length; d0++) {
        var p0 = byId[drafts[d0].id];
        if (p0) drafts[d0].position = { x: p0.x, y: p0.y };
      }
    });
    pageLog("info", "portal bypass ext=0 att=0 hidTokens=0");
    return { ext: 0, att: 0, hidTokens: 0 };
  }

  try {
    /* 1) 删除雾效 metadata */
    if (ext) {
      await OBR.scene.items.updateItems(Object.keys(snapMeta), function (drafts) {
        for (var d1 = 0; d1 < drafts.length; d1++) {
          var rem = snapMeta[drafts[d1].id];
          if (!rem || !drafts[d1].metadata) continue;
          for (var rk in rem) if (Object.prototype.hasOwnProperty.call(rem, rk)) delete drafts[d1].metadata[rk];
        }
      });
    }
    /* 2) 隐藏 attachment */
    for (var ah = 0; ah < attSnap.length; ah++) {
      try {
        await attSnap[ah].api.updateItems([attSnap[ah].id], function (drafts) {
          for (var d2 = 0; d2 < drafts.length; d2++) drafts[d2].visible = false;
        });
      } catch (eHideAtt) { pageLog("info", "portal bypass warn attachment hide"); }
    }
    /* 3) 隐藏 token 自身 + 4) 写位置 */
    await OBR.scene.items.updateItems(ids, function (drafts) {
      for (var d3 = 0; d3 < drafts.length; d3++) {
        drafts[d3].visible = false;
        var p3 = byId[drafts[d3].id];
        if (p3) drafts[d3].position = { x: p3.x, y: p3.y };
      }
    });
  } catch (eMove) {
    pageLog("info", "portal bypass warn move：" + errText(eMove));
  } finally {
    /* 5) 恢复：token visible → attachment visible → metadata 原值 */
    try {
      await OBR.scene.items.updateItems(ids, function (drafts) {
        for (var d4 = 0; d4 < drafts.length; d4++) {
          if (Object.prototype.hasOwnProperty.call(tokenVisible, drafts[d4].id)) drafts[d4].visible = tokenVisible[drafts[d4].id];
        }
      });
    } catch (eRestoreT) { pageLog("info", "portal bypass warn restore token"); }
    for (var ar = 0; ar < attSnap.length; ar++) {
      try {
        var visVal = attSnap[ar].visible;
        await attSnap[ar].api.updateItems([attSnap[ar].id], function (drafts) {
          for (var d5 = 0; d5 < drafts.length; d5++) drafts[d5].visible = visVal;
        });
      } catch (eRestoreA) { pageLog("info", "portal bypass warn restore attachment"); }
    }
    try {
      await OBR.scene.items.updateItems(Object.keys(snapMeta), function (drafts) {
        for (var d6 = 0; d6 < drafts.length; d6++) {
          var back = snapMeta[drafts[d6].id];
          if (!back) continue;
          if (!drafts[d6].metadata || typeof drafts[d6].metadata !== "object") drafts[d6].metadata = {};
          for (var bk in back) if (Object.prototype.hasOwnProperty.call(back, bk)) drafts[d6].metadata[bk] = back[bk];
        }
      });
    } catch (eRestoreM) { pageLog("info", "portal bypass warn restore metadata"); }
  }
  pageLog("info", "portal bypass ext=" + ext + " att=" + attCount + " hidTokens=" + ids.length);
  return { ext: ext, att: attCount, hidTokens: ids.length };
}

async function onPortalTeleport(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  var destId = data && typeof data.destinationId === "string" ? data.destinationId : "";
  var tokenIds = data && Array.isArray(data.tokenIds) ? data.tokenIds : [];
  if (!destId || !tokenIds.length) return;
  var now = Date.now();
  if (portalSuppressed(now, portalSuppressUntil)) return;
  try {
    var all = await OBR.scene.items.getItems();
    var dest = null;
    for (var i = 0; i < all.length; i++) if (all[i].id === destId) dest = portalOf(all[i]);
    if (!dest) return;
    var tokens = all.filter(function (it) { return tokenIds.indexOf(it.id) >= 0; });
    if (!tokens.length) return;
    /* v2.5.8：传送显式授权 —— 仅 GM 或所有目标 token 的创建者。 */
    var teleRole = "";
    var telePid = "";
    try { teleRole = await OBR.player.getRole(); } catch (eRole) { teleRole = ""; }
    try { telePid = await OBR.player.getId(); } catch (ePid) { telePid = ""; }
    var authorized = teleRole === "GM";
    if (!authorized) {
      authorized = tokens.every(function (it) { return !!(telePid && it.createdUserId === telePid); });
    }
    if (!authorized) {
      pageLog("info", "portal teleport denied role=" + teleRole + " pid=" + telePid + " tokens=" + tokens.length);
      return;
    }
    var dpiTele = await portalSceneDpi();
    var radii = tokens.map(function (it) { return portalTokenRadius(it, dpiTele); });
    var walls = portalWallSegments(all);
    var positions = portalPlanTeleport(dest.center, radii, walls);
    if (!positions) {
      pageLog("info", "portal plan fail tokens=" + tokens.length + " radius=" + radii.join(",") + " walls=" + walls.length);
      notify("传送失败：目的地附近没有能避开墙的位置，请城主把目的地挪开一点", "WARNING");
      return;
    }
    pageLog("info", "portal plan n=" + positions.length + " walls=" + walls.length +
      " dest=" + Math.round(dest.center.x) + "," + Math.round(dest.center.y) +
      " pos=" + positions.map(function (p) { return Math.round(p.x) + "," + Math.round(p.y); }).join(";"));
    if (!walls.length) pageLog("info", "portal plan warn：未检测到原生 WALL（可能是其它插件的墙/手绘线）");
    if (walls.length) pageLog("info", "portal plan walls[0] a=" + Math.round(walls[0].a.x) + "," + Math.round(walls[0].a.y) + " b=" + Math.round(walls[0].b.x) + "," + Math.round(walls[0].b.y));
    var byId = {};
    var allPortals = portalListOf(all);
    for (var t = 0; t < tokens.length; t++) {
      byId[tokens[t].id] = positions[t];
      portalWritingIds[tokens[t].id] = true;
      portalTeleportLanded[tokens[t].id] = { x: positions[t].x, y: positions[t].y };
    }
    /* 先关目的地窗（不挡 UI），再临时绕过雾效插件写位置。 */
    try { await closeWin("portalDest"); } catch (e2) {  }
    try {
      await moveTokensWithFogBypass(tokens, byId);
    } catch (eBypass) {
      pageLog("info", "portal bypass warn：" + errText(eBypass));
      try {
        await OBR.scene.items.updateItems(Object.keys(byId), function (drafts) {
          for (var d = 0; d < drafts.length; d++) {
            var pos = byId[drafts[d].id];
            if (pos) drafts[d].position = { x: pos.x, y: pos.y };
          }
        });
      } catch (eFallback) { stepFail("执行传送", eFallback); }
    }
    portalSuppressUntil = Date.now() + PORTAL_SUPPRESS_MS;
    portalDestOpen = false;
    setTimeout(function () {
      for (var w = 0; w < tokens.length; w++) delete portalWritingIds[tokens[w].id];
    }, 500);
    pageLog("info", "传送完成：" + tokens.length + " 枚 token → " + dest.name);
  } catch (e) {
    stepFail("执行传送", e);
  }
}
async function onPortalItemsChange() {
  if (portalDetectTimer) clearTimeout(portalDetectTimer);
  portalDetectTimer = setTimeout(function () {
    portalDetectTimer = null;
    void portalDetectDragEnd();
  }, 200);
}
/** v2.5.8：目的地选择窗接进通用窗口框架（可拖动 / 位置记忆 / reclamp）。 */
/* ---------- v2.5.8：隐形门 GM ghost ---------- */
var portalGhostSig = "";
async function portalGhostSync(all) {
  var role = "";
  try { role = await OBR.player.getRole(); } catch (e) { role = ""; }
  if (!OBR.scene || !OBR.scene.local) return;
  var invisible = [];
  for (var i = 0; i < (all || []).length; i++) {
    var it = all[i];
    if (!it || !it.metadata || !it.metadata[KEY_PORTAL]) continue;
    var meta = portalMeta(it.metadata[KEY_PORTAL]);
    if (meta.visible === false) invisible.push({ item: it, meta: meta });
  }
  var sigParts = [];
  for (var g = 0; g < invisible.length; g++) {
    var ii = invisible[g].item, mm = invisible[g].meta;
    sigParts.push([ii.id, ii.position.x, ii.position.y, ii.scale && ii.scale.x, mm.radius, mm.name].join(":"));
  }
  var sig = (role === "GM" ? "GM|" : "PLAYER|") + sigParts.join("|");
  if (sig === portalGhostSig) return 0;
  portalGhostSig = sig;
  try {
    var locals = await OBR.scene.local.getItems();
    var old = [];
    for (var l = 0; l < (locals || []).length; l++) {
      if (locals[l] && locals[l].metadata && locals[l].metadata[PORTAL_GHOST_TAG]) old.push(locals[l].id);
    }
    if (old.length) await OBR.scene.local.deleteItems(old);
  } catch (e0) {  }
  if (role !== "GM" || !invisible.length) return 0;
  var dpi = await portalSceneDpi();
  var ghosts = [];
  for (var k = 0; k < invisible.length; k++) {
    var itG = invisible[k].item, metaG = invisible[k].meta;
    var scale = portalScaleFor(metaG.radius, dpi);
    var ghost = buildImage(
      { width: 150, height: 150, url: PORTAL_ICON_URL, mime: "image/png" },
      { dpi: 150, offset: { x: 75, y: 75 } }
    )
      .position({ x: Number(itG.position.x) || 0, y: Number(itG.position.y) || 0 })
      .scale({ x: scale, y: scale })
      .layer("ATTACHMENT")
      .locked(true)
      .disableHit(true)
      .visible(true)
      .opacity(0.45)
      .metadata({ [PORTAL_GHOST_TAG]: itG.id, "名称": "隐藏门" })
      .build();
    ghosts.push(ghost);
  }
  try {
    if (ghosts.length) await OBR.scene.local.addItems(ghosts);
  } catch (e1) { pageLog("err", "portal ghost 创建失败：" + errText(e1)); }
  pageLog("info", "portal ghost 重建 n=" + ghosts.length);
  return ghosts.length;
}

/* ---------- v2.5.8：成对创建（第二个 mode） ---------- */
var portalPairFirst = null;
var portalPairPreviewId = null;
var portalPairLineId = null;
async function portalPairClear() {
  portalPairFirst = null;
  if (portalPairPreviewId) {
    var pid = portalPairPreviewId; portalPairPreviewId = null;
    try { await OBR.scene.local.deleteItems([pid]); } catch (e) {  }
  }
  if (portalPairLineId) {
    var lid = portalPairLineId; portalPairLineId = null;
    try { await OBR.scene.local.deleteItems([lid]); } catch (e2) {  }
  }
}
async function portalPairPreview(center, to) {
  try {
    var dpi = await portalSceneDpi();
    var scale = portalScaleFor(70, dpi);
    var item = buildImage(
      { width: 150, height: 150, url: PORTAL_ICON_URL, mime: "image/png" },
      { dpi: 150, offset: { x: 75, y: 75 } }
    ).position({ x: Number(center.x) || 0, y: Number(center.y) || 0 }).scale({ x: scale, y: scale })
      .layer("ATTACHMENT").locked(true).disableHit(true).visible(true).opacity(0.6)
      .metadata({ [PORTAL_PAIR_TAG]: true }).build();
    if (!portalPairPreviewId) {
      await OBR.scene.local.addItems([item]);
      portalPairPreviewId = item.id;
    } else {
      await OBR.scene.local.updateItems([portalPairPreviewId], function (drafts) {
        for (var i = 0; i < drafts.length; i++) drafts[i].position = { x: center.x, y: center.y };
      });
    }
    if (to && typeof buildLine === "function") {
      if (!portalPairLineId) {
        var line = buildLine().position({ x: 0, y: 0 }).startPosition(center).endPosition(to)
          .strokeColor("#58c7ff").strokeOpacity(0.9).strokeWidth(4).strokeDash([18, 12])
          .layer("CONTROL").locked(true).disableHit(true).visible(true)
          .metadata({ [PORTAL_PAIR_TAG]: true }).build();
        await OBR.scene.local.addItems([line]);
        portalPairLineId = line.id;
      } else {
        await OBR.scene.local.updateItems([portalPairLineId], function (drafts) {
          for (var j = 0; j < drafts.length; j++) {
            drafts[j].startPosition = { x: center.x, y: center.y };
            drafts[j].endPosition = { x: to.x, y: to.y };
          }
        });
      }
    }
  } catch (e3) { pageLog("err", "portal pair preview 失败：" + errText(e3)); }
}
async function portalPairCreate(first, second) {
  var tag = "P-" + Math.floor(Math.random() * 0xffff).toString(16).toUpperCase().padStart(4, "0");
  pageLog("info", "portal pair create tag=" + tag + " at=" + first.x + "," + first.y + " / " + second.x + "," + second.y);
  var a = await portalCreate(first, 70, { name: "传送门 A", tag: tag });
  var b = await portalCreate(second, 70, { name: "传送门 B", tag: tag });
  await portalPairClear();
  return [a, b];
}

async function openDestinationPopover(portalId, tokenIds) {
  if (portalDestOpening || portalDestOpen) {
    pageLog("info", "portal dest skip（已开/并发）");
    return false;
  }
  portalDestOpening = true;
  try {
    /* 打开前先清同 id（以及历史旧 id）残留，避免新旧两个目的地窗叠在一起。 */
    try { await OBR.popover.close(ID_PORTAL_DEST); } catch (e0) {  }
    try { await OBR.popover.close(portalOldDestId); } catch (e0b) {  }
    await openWin("portalDest", URL_PORTAL_DEST + "?portal=" + encodeURIComponent(portalId) +
      "&tokens=" + encodeURIComponent((tokenIds || []).join(",")));
    portalDestOpen = true;
    pageLog("info", "portal dest open（锁）");
    setTimeout(function () { portalDestOpen = false; }, 10000);
    return true;
  } catch (e) {
    pageLog("err", "打开传送目的地选择失败：" + errText(e));
    return false;
  } finally {
    portalDestOpening = false;
  }
}
async function portalDetectDragEnd() {
  var role = "";
  var myId = "";
  try { role = await OBR.player.getRole(); } catch (e) { role = ""; }
  try { myId = await OBR.player.getId(); } catch (e2) { myId = ""; }
  var all = [];
  try { all = await OBR.scene.items.getItems(); } catch (e3) { return; }
  try { portalLifecycleSync(all); } catch (eLife) { /* 诊断失败不影响侦测 */ }
  try { await portalScaleRadiusSync(all); } catch (eScale) { /* 缩放同步失败不影响拖动侦测 */ }
  var allPortals = portalListOf(all);
  var portals = allPortals.filter(function (p) { return p.visible !== false; });
  try { await portalGhostSync(all); } catch (eGhost) { /* ghost 失败不影响检测 */ }
  if (!portals.length) return;
  var sel = [];
  try { sel = (await OBR.player.getSelection()) || []; } catch (e4) { sel = []; }
  var tokenMap = {};
  for (var i = 0; i < all.length; i++) {
    var it = all[i];
    if (!it || (it.type !== "IMAGE" && it.type !== "MOUNT")) continue;
    if (it.metadata && it.metadata[KEY_PORTAL]) continue;
    tokenMap[it.id] = it;
  }
  var moved = [];
  for (var id in tokenMap) {
    if (!Object.prototype.hasOwnProperty.call(tokenMap, id)) continue;
    var tok = tokenMap[id];
    var pos = { x: tok.position.x, y: tok.position.y };
    var prev = portalBaseline[id];
    if (prev && Math.hypot(pos.x - prev.x, pos.y - prev.y) > 1) moved.push(tok);
    portalBaseline[id] = pos;
  }
  portalBaselineReady = true;
  var suppress = Date.now() < portalSuppressUntil;
  var candidates = [];
  for (var m = 0; m < moved.length; m++) {
    var tokM = moved[m];
    var owns = role === "GM" || (myId && tokM.createdUserId === myId) || (myId && tokM.lastModifiedUserId === myId) || sel.indexOf(tokM.id) >= 0;
    if (!owns) continue;
    if (portalWritingIds[tokM.id]) { pageLog("info", "portal skip（自己写入）token=" + tokM.id); continue; }
    var landed = portalTeleportLanded[tokM.id];
    if (landed) {
      if (Math.hypot(tokM.position.x - landed.x, tokM.position.y - landed.y) <= 1) {
        pageLog("info", "portal skip（传送落点未再变化）token=" + tokM.id);
        continue;
      }
      delete portalTeleportLanded[tokM.id]; /* 用户又拖动了 → 恢复手动触发 */
    }
    if (suppress) { pageLog("info", "portal skip（冷却）token=" + tokM.id); continue; }
    if (portalDestOpen) { pageLog("info", "portal skip（目的地窗已开）token=" + tokM.id); continue; }
    for (var p2 = 0; p2 < portals.length; p2++) {
      var pp = portals[p2];
      if (Math.hypot(tokM.position.x - pp.center.x, tokM.position.y - pp.center.y) <= pp.radius) {
        candidates.push({ id: tokM.id, portal: pp });
        break;
      }
    }
  }
  if (suppress || portalDestOpen || !candidates.length) return;
  var origin = candidates[0];
  var dests = portalDestinations(allPortals, origin.portal.itemId);
  if (!dests.length) return;
  var tokenIds = [];
  for (var s2 = 0; s2 < sel.length; s2++) if (tokenMap[sel[s2]]) tokenIds.push(sel[s2]);
  for (var c2 = 0; c2 < candidates.length; c2++) if (tokenIds.indexOf(candidates[c2].id) < 0) tokenIds.push(candidates[c2].id);
  var triggerKey = origin.portal.itemId + "|" + tokenIds.slice().sort().join(",");
  var triggerNow = Date.now();
  if (triggerKey === portalDestLastKey && triggerNow - portalDestLastAt < 500) {
    pageLog("info", "portal dest skip（500ms 内重复触发）");
    return;
  }
  portalDestLastKey = triggerKey;
  portalDestLastAt = triggerNow;
  try {
    await openDestinationPopover(origin.portal.itemId, tokenIds);
  } catch (e5) {
    portalDestOpen = false;
    pageLog("err", "打开传送目的地选择失败：" + errText(e5));
  }
}

function resetPortalDestOpen() { portalDestOpen = false; }

var booted = false;
var bootStatus = { tool: false, menu: false, button: false, scene: false };

async function syncSceneButton() {
  if (!booted) return false;
  if (await sceneReady()) {
    bootStatus.scene = true;
    try {
      await openButton();
      return true;
    } catch (e) {
      if (!bootStatus.button) stepFail("打开右下角浮动按钮", e);
      return false;
    }
  }
  await closeButton();
  await closeInfo();
  return false;
}

async function sendHello(channel, payload) {
  try {
    await OBR.broadcast.sendMessage(channel, payload, { destination: "LOCAL" });
  } catch (e) {
    pageLog("err", "broadcast 失败：" + errText(e));
  }
}
