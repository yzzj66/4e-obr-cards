/* 4eNEXT to owlbear · background 分段：token 血条 / 场景 viewer（由 dev/build-background.mjs 按文件名顺序拼接；不要直接加载本段） */
function scheduleRefresh() {
  if (pendingRefresh) return;
  pendingRefresh = setTimeout(function () {
    pendingRefresh = null;
    void refreshInfo();
  }, 120);
}

async function sceneReady() {
  try { return await OBR.scene.isReady(); } catch (e) { return false; }
}

var BAR_TAG = NS + "/bar";

var barEntries = {};
var barTimer = null;
var barBusy = false;
var barAgain = false;
var barUnsupported = false;
var barSwept = false;
var cachedDpi = 0;

var barThreshold = -1;
async function sceneViewer() {
  var out = { role: "", id: "", threshold: PLAYER_THRESHOLD_DEFAULT };
  try { out.role = await OBR.player.getRole(); } catch (e1) {  }
  try { out.id = await OBR.player.getId(); } catch (e2) {  }
  if (barThreshold >= 0) { out.threshold = barThreshold; return out; }
  try {
    if (OBR.scene && typeof OBR.scene.getMetadata === "function") {
      var meta = await OBR.scene.getMetadata();
      var raw = meta ? meta[KEY_PLAYER_THRESHOLD] : null;
      if (typeof raw === "number" && isFinite(raw) && raw >= 0 && raw <= 100) out.threshold = Math.round(raw);
    }
  } catch (e3) {  }
  barThreshold = out.threshold;
  return out;
}

function barBuildersOk() {
  return typeof buildCurve === "function" && typeof buildText === "function";
}

function readIntOrNull(v) {
  return typeof v === "number" && isFinite(v) ? Math.round(v) : null;
}

function readDefenses(raw) {
  if (!raw || typeof raw !== "object") return null;
  var out = null;
  for (var i = 0; i < DEF_KEYS.length; i++) {
    var k = DEF_KEYS[i];
    var n = readIntOrNull(raw[k]);
    if (n === null) continue;
    if (!out) out = {};
    out[k] = Math.max(0, n);
  }
  return out;
}

function hpBarEnabled(item) {
  var flag = item && item.metadata ? item.metadata[KEY_HPBAR] : undefined;
  return flag !== false;
}

function hasHpBarData(item) {
  /* v1.8.4：用户显式「移除血条组件」后（enabled === false），即使 hp 数据还留着也不再算「有血条」，
     否则选中 token 又会自动弹编辑窗（真机 bug）。右键「编辑血条」仍走 onHpBarEdit，不经过这里。 */
  if (!hpBarEnabled(item)) return false;
  if (!item || !item.metadata) return false;
  if (item.metadata[KEY_HPBAR] === true) return true;
  var m = item.metadata[KEY_HP];
  if (!m || typeof m !== "object") return false;
  if (readIntOrNull(m.cur) !== null) return true;
  if (typeof m.max === "number" && isFinite(m.max) && m.max > 0) return true;
  if (readIntOrNull(m.temp) !== null) return true;
  if (readIntOrNull(m.surges) !== null) return true;
  if (m.defenses && typeof m.defenses === "object" && Object.keys(m.defenses).length) return true;
  return false;
}

function quantiseRatio(ratio, thresholdPercent) {
  if (!(thresholdPercent > 0)) return ratio;
  var step = thresholdPercent / 100;
  if (step >= 1) return ratio > 0 ? 1 : 0;
  return Math.max(0, Math.min(1, Math.ceil(ratio / step) * step));
}

function readHpMeta(item) {
  var m = item && item.metadata ? item.metadata[KEY_HP] : null;
  if (!m || typeof m !== "object") return null;
  var cur = readIntOrNull(m.cur);
  var max = typeof m.max === "number" && isFinite(m.max) && m.max > 0 ? Math.round(m.max) : null;
  var temp = typeof m.temp === "number" && isFinite(m.temp) ? Math.max(0, Math.round(m.temp)) : 0;
  if (cur === null && max === null) return null;
  var surges = typeof m.surges === "number" && isFinite(m.surges) ? Math.max(0, Math.round(m.surges)) : null;
  var surgesMax = typeof m.surgesMax === "number" && isFinite(m.surgesMax) && m.surgesMax > 0
    ? Math.round(m.surgesMax) : null;
  return {
    cur: cur, max: max, temp: temp,
    surges: surges, surgesMax: surgesMax,
    defenses: readDefenses(m.defenses),

    locked: m.locked !== false,
    hide: m.hide === true,
    name: item && typeof item.name === "string" ? item.name.trim().slice(0, 120) : ""
  };
}

async function sceneDpi() {
  if (cachedDpi > 0) return cachedDpi;
  try {
    if (OBR.scene.grid && typeof OBR.scene.grid.getDpi === "function") cachedDpi = await OBR.scene.grid.getDpi();
  } catch (e) {
    cachedDpi = 0;
  }
  if (!(cachedDpi > 0)) cachedDpi = 150;
  return cachedDpi;
}

/* v2.5.8：用户样板布局 —— 底部比例横条 + 左侧三圆（强/反/意）+ 右下 AC 盾，不再用环形。
 * 坐标全部相对 token 包围盒（宽 64%、高 10% 短边），s = min(w,h)/dpi 沿用旧缩放。 */

/** 圆角矩形多边形（以中心为原点，24 段近似；血条 / 填充都用它）。 */
function roundedRectPoints(W, H, R, segments) {
  var w = Math.max(0, W), h = Math.max(0, H);
  var r = Math.max(0, Math.min(R, Math.min(w, h) / 2));
  var perArc = Math.max(2, Math.round((segments || 24) / 4));
  var x0 = -w / 2, y0 = -h / 2;
  var pts = [];
  function arc(cx, cy, a0, a1) {
    for (var i = 0; i <= perArc; i++) {
      var a = a0 + (a1 - a0) * (i / perArc);
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
  }
  arc(x0 + r, y0 + r, Math.PI, Math.PI * 1.5);
  arc(x0 + w - r, y0 + r, -Math.PI / 2, 0);
  arc(x0 + w - r, y0 + h - r, 0, Math.PI / 2);
  arc(x0 + r, y0 + h - r, Math.PI / 2, Math.PI);
  return pts;
}

/* 四防颜色（样板）：强韧粉 / 反射黄 / 意志蓝；AC 盾深灰蓝。 */
var BAR_DEF_COLORS = { fort: "#f0a5ab", reflex: "#f5e884", will: "#8e9dd6" };
var BAR_DEF_ORDER = ["fort", "reflex", "will"];

function shieldPoints(W, H, segments) {
  var seg = segments || 14;
  var pts = [];
  var cornerR = Math.min(W, H) * 0.18;
  var sideStraightBottom = H * 0.42;
  var i, t, a;
  for (i = 0; i <= seg; i++) {
    t = i / seg; a = -Math.PI + (Math.PI / 2) * t;
    pts.push({ x: cornerR + Math.cos(a) * cornerR, y: cornerR + Math.sin(a) * cornerR });
  }
  for (i = 0; i <= seg; i++) {
    t = i / seg; a = -Math.PI / 2 + (Math.PI / 2) * t;
    pts.push({ x: W - cornerR + Math.cos(a) * cornerR, y: cornerR + Math.sin(a) * cornerR });
  }
  pts.push({ x: W, y: sideStraightBottom });
  var segs2 = seg * 2;
  for (i = 1; i <= segs2; i++) {
    t = i / segs2;
    var u = 1 - t;
    pts.push({
      x: u * u * W + 2 * u * t * (W * 0.85) + t * t * (W / 2),
      y: u * u * sideStraightBottom + 2 * u * t * (H * 0.92) + t * t * H
    });
  }
  for (i = 1; i <= segs2; i++) {
    t = i / segs2;
    var v = 1 - t;
    pts.push({
      x: v * v * (W / 2) + 2 * v * t * (W * 0.15) + t * t * 0,
      y: v * v * H + 2 * v * t * (H * 0.92) + t * t * sideStraightBottom
    });
  }
  return pts;
}

function circlePoints(D, segments) {
  var n = Math.max(8, Math.round(segments || DEF_CIRCLE_SEGMENTS));
  var r = D / 2;
  var out = [];
  for (var i = 0; i < n; i++) {
    var a = -Math.PI / 2 + (Math.PI * 2) * (i / n);
    out.push({ x: r + Math.cos(a) * r, y: r + Math.sin(a) * r });
  }
  return out;
}

function quantiseBarRatio(cur, max) {
  var r = max > 0 ? Math.max(0, Math.min(1, cur / max)) : 0;
  if (r <= 0) return 0;
  return Math.min(1, Math.ceil(r / 0.25) * 0.25);
}
function barLayout(bounds, dpi, hp, viewer) {
  var max = hp.max > 0 ? hp.max : (hp.cur !== null ? Math.max(1, hp.cur) : 1);
  var cur = hp.cur === null ? max : hp.cur;
  var ratio = Math.max(0, Math.min(1, cur / max));
  var bloodied = max > 0 ? cur <= max / 2 : false;
  var s = Math.min(bounds.width, bounds.height) / dpi;
  if (!isFinite(s) || s <= 0) s = 1;
  s = Math.max(0.2, Math.min(6, s));

  var exact = !viewer || viewer.exact !== false;
  var threshold = viewer && typeof viewer.threshold === "number" ? viewer.threshold : PLAYER_THRESHOLD_DEFAULT;
  var shownRatio = exact ? ratio : quantiseRatio(ratio, threshold);
  var short = Math.min(bounds.width, bounds.height);

  /* 底部血条：宽 64% token 宽、高 10% 短边、底边距 4% 短边、圆角 = 高/2。 */
  var barW = Math.max(4 * s, bounds.width * 0.64);
  var barH = Math.max(2 * s, short * 0.10);
  var gap = short * 0.04;
  var barCx = bounds.center.x;
  var barCy = bounds.max.y - gap - barH / 2;
  var bar = {
    cx: barCx, cy: barCy, left: barCx - barW / 2, top: barCy - barH / 2,
    width: barW, height: barH, radius: Math.min(barH / 2, barW / 2),
    ratio: shownRatio, fillW: Math.max(0, barW * shownRatio),
    color: bloodied ? COLOR_HP_BLOODIED : "#b00000",
    track: "#3a1414", trackOpacity: 0.8
  };

  /* 条内文字：精确时 cur/max（+temp 后缀）；按条宽 / 条高自适应，装不下就隐藏。 */
  var hpText = exact ? (String(cur) + "/" + max + (hp.temp > 0 ? " +" + hp.temp : "")) : "";
  var hpFont = 0, hpTextW = 0, hpTextH = 0, hpTextFits = false;
  if (hpText) {
    var tryFont = Math.max(3 * s, Math.min(barH * 0.78, 14 * s));
    var fontFloor = 3 * s;
    for (var fitTry = 0; fitTry < 48; fitTry++) {
      var needW = Math.max(4 * s, hpText.length * tryFont * 0.62);
      var needH = Math.max(3 * s, tryFont * 1.2);
      if (needW <= barW * 0.92 && needH <= barH * 0.98) {
        hpFont = tryFont; hpTextW = needW; hpTextH = needH; hpTextFits = true;
        break;
      }
      if (!(tryFont > fontFloor)) break;
      tryFont = Math.max(fontFloor, tryFont * 0.9);
    }
  }
  if (!hpTextFits) { hpText = ""; hpFont = 0; hpTextW = 0; hpTextH = 0; }
  var barText = {
    text: hpText, font: hpFont, width: hpTextW, height: hpTextH,
    x: barCx - hpTextW / 2, y: barCy - hpTextH / 2,
    fits: hpTextFits, visible: exact && hpTextFits && !!hpText
  };

  /* 左侧竖排三圆：直径 16% 短边、左边距 6%、间距 4%，从血条上方往上排（上 → 下 = 强/反/意）。 */
  var dDef = short * 0.16;
  var defMargin = short * 0.06;
  var defGap = short * 0.04;
  var defX = bounds.min.x + defMargin + dDef / 2;
  var yBottom = barCy - barH / 2 - gap - dDef / 2;
  var defs = [];
  var present = [];
  if (hp.defenses) {
    for (var di = 0; di < BAR_DEF_ORDER.length; di++) {
      var dk = BAR_DEF_ORDER[di];
      if (typeof hp.defenses[dk] === "number") present.push(dk);
    }
  }
  for (var dj = present.length - 1; dj >= 0; dj--) {
    var key = present[dj];
    var val = hp.defenses[key];
    var txt = String(val);
    defs.unshift({
      key: key, value: val, text: txt, d: dDef, x: defX, y: yBottom,
      color: BAR_DEF_COLORS[key],
      fontSize: Math.max(8 * s, dDef * (txt.length > 2 ? 0.42 : 0.5))
    });
    yBottom -= dDef + defGap;
  }
  /* 玩家（非精确）沿用旧 viewer 逻辑：不画四防图形、不显示数字。 */
  var showDefenses = exact && defs.length > 0;

  /* 右下角 AC 盾：宽 20% 短边、高按盾形比例 1.08，右下内缩 4%，白描边。 */
  var shield = null;
  if (exact && hp.defenses && typeof hp.defenses.ac === "number") {
    var sw = short * 0.20;
    var sh = sw * 1.08;
    var inset = short * 0.04;
    var acTxt = String(hp.defenses.ac);
    shield = {
      key: "ac", value: hp.defenses.ac, text: acTxt, w: sw, h: sh,
      cx: bounds.max.x - inset - sw / 2,
      cy: bounds.max.y - inset - sh / 2,
      strokeWidth: Math.max(1, 1.5 * s),
      fontSize: Math.max(8 * s, sw * (acTxt.length > 2 ? 0.42 : 0.5))
    };
  }

  return {
    scale: s, exact: exact,
    ratio: shownRatio, rawRatio: ratio,
    bloodied: bloodied,
    bar: bar, barText: barText,
    textVisible: barText.visible,
    hpText: hpText, hpFont: hpFont, hpTextW: hpTextW, hpTextH: hpTextH,
    hpTextX: barText.x, hpTextY: barText.y, hpTextFits: hpTextFits,
    colorFill: bar.color,
    showDefenses: showDefenses, defs: showDefenses ? defs : [],
    shield: shield,
    d: dDef, dDef: dDef, gap: gap
  };
}

function barRolesKey(L) {
  var defs = L.defs && L.defs.length ? "D" + L.defs.map(function (x) { return x.key; }).join("") : "";
  return defs + (L.shield ? "A" : "") + (L.textVisible ? "T" : "");
}

function barSig(hp, L) {
  var d = hp.defenses;
  var b = L.bar || {};
  return [
    hp.cur, hp.max, hp.temp,
    d ? [d.ac, d.fort, d.reflex, d.will].join(",") : "",
    hp.locked ? 1 : 0, L.exact ? 1 : 0,
    Math.round(b.width * 10), Math.round(b.height * 10),
    Math.round(L.ratio * 1000),
    Math.round(L.scale * 1000),
    L.defs ? L.defs.length : 0,
    L.shield ? 1 : 0
  ].join("|");
}
function barMeta(tokenId, role, extra) {
  var box = {};
  var tag = { owner: tokenId, role: role };
  if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) tag[k] = extra[k];
  box[BAR_TAG] = tag;
  return box;
}
function findDef(L, key) {
  for (var i = 0; i < L.defs.length; i++) if (L.defs[i].key === key) return L.defs[i];
  return null;
}

function barCurveItem(tokenId, role, points, x, y, opt) {
  opt = opt || {};
  var b = barCommon(buildCurve(), tokenId, role, BAR_Z[role] || 10000)
    .fillColor(opt.fill || "#ffffff")
    .fillOpacity(typeof opt.fillOpacity === "number" ? opt.fillOpacity : 1)
    .strokeColor(opt.stroke || "#000000")
    .strokeOpacity(typeof opt.strokeOpacity === "number" ? opt.strokeOpacity : 0)
    .strokeWidth(typeof opt.strokeWidth === "number" ? opt.strokeWidth : 0)
    .tension(0)
    .closed(opt.closed !== false)
    .points(points)
    .position({ x: x, y: y })
    .visible(opt.visible !== false);
  if (opt.extra) b.metadata(barMeta(tokenId, role, opt.extra));
  return b.build();
}

function barTextItem(tokenId, role, text, font, color, x, y, w, h, opt) {
  opt = opt || {};
  var b = barCommon(buildText(), tokenId, role, BAR_Z[role] || 12400)
    .plainText(text).textType("PLAIN")
    .textAlign(opt.align || "CENTER").textAlignVertical("MIDDLE")
    .fontFamily("Roboto, sans-serif").fontSize(font)
    .fontWeight(opt.weight || 700)
    .fillColor(color || "#ffffff").fillOpacity(1)
    .strokeColor(opt.stroke || "#000000")
    .strokeOpacity(typeof opt.strokeOpacity === "number" ? opt.strokeOpacity : 0.7)
    .strokeWidth(Math.max(0.4, typeof opt.strokeWidth === "number" ? opt.strokeWidth : 0.5))
    .lineHeight(0.95).width(w).height(h)
    .position({ x: x, y: y })
    .visible(opt.visible !== false);

  if (opt.extra) b.metadata(barMeta(tokenId, role, opt.extra));
  return b.build();
}

function findShield(L, key) {
  for (var i = 0; i < L.shields.length; i++) if (L.shields[i].key === key) return L.shields[i];
  return null;
}

function barCommon(builder, tokenId, role, z) {
  return builder
    .position({ x: 0, y: 0 })
    .layer("ATTACHMENT")
    .attachedTo(tokenId)
    .locked(true)
    .disableHit(true)
    .visible(true)
    .disableAutoZIndex(true)
    .zIndex(z)
    .disableAttachmentBehavior(["SCALE", "ROTATION", "LOCKED", "COPY"])
    .metadata(barMeta(tokenId, role));
}

function buildBarItems(tokenId, L) {
  var items = [];
  var bar = L.bar;
  var i;

  /* v2.5.8 底部圆角横条：深红轨道 + 按 cur/max 比例的左→右填充。 */
  items.push(barCurveItem(tokenId, "bar-bg",
    roundedRectPoints(bar.width, bar.height, bar.radius, 24), bar.cx, bar.cy,
    { fill: bar.track, fillOpacity: bar.trackOpacity }));
  items.push(barCurveItem(tokenId, "bar-fill",
    roundedRectPoints(bar.fillW, bar.height, Math.min(bar.radius, bar.fillW / 2), 16),
    bar.left + bar.fillW / 2, bar.cy,
    { fill: L.colorFill, fillOpacity: 0.95, visible: bar.ratio > 0 }));
  items.push(barTextItem(tokenId, "bar-text", L.barText.text, L.barText.font, "#ffffff",
    L.barText.x, L.barText.y, L.barText.width, L.barText.height,
    { strokeWidth: Math.max(0.4, L.barText.font * 0.09), visible: L.textVisible }));

  /* 左侧三圆：强韧 / 反射 / 意志。 */
  for (i = 0; i < L.defs.length; i++) {
    var cd = L.defs[i];
    items.push(barCurveItem(tokenId, "def", circlePoints(cd.d, DEF_CIRCLE_SEGMENTS),
      cd.x - cd.d / 2, cd.y - cd.d / 2,
      {
        fill: cd.color, fillOpacity: 1, stroke: "#1c2330", strokeOpacity: 1,
        strokeWidth: Math.max(0.8, cd.d * 0.035), extra: { key: cd.key }
      }));
    items.push(barTextItem(tokenId, "def-text", cd.text, cd.fontSize, "#ffffff",
      cd.x - cd.d / 2, cd.y - cd.d / 2, cd.d, cd.d,
      { strokeWidth: Math.max(0.4, cd.d * 0.02), extra: { key: cd.key } }));
  }

  /* 右下角 AC 盾。 */
  if (L.shield) {
    var sh = L.shield;
    items.push(barCurveItem(tokenId, "ac-shield",
      shieldPoints(sh.w, sh.h, 14), sh.cx - sh.w / 2, sh.cy - sh.h / 2,
      {
        fill: "#393e50", fillOpacity: 1, stroke: "#ffffff", strokeOpacity: 1,
        strokeWidth: sh.strokeWidth, extra: { key: "ac" }
      }));
    items.push(barTextItem(tokenId, "ac-text", sh.text, sh.fontSize, "#ffffff",
      sh.cx - sh.w / 2, sh.cy - sh.h / 2, sh.w, sh.h,
      { strokeWidth: Math.max(0.4, sh.w * 0.02), extra: { key: "ac" } }));
  }

  return items;
}
async function addBar(tokenId, L) {
  var items = buildBarItems(tokenId, L);
  await OBR.scene.local.addItems(items);
  var ids = [];
  for (var i = 0; i < items.length; i++) ids.push(items[i].id);
  return ids;
}

async function patchBar(entry, L) {
  var bar = L.bar;
  await OBR.scene.local.updateItems(entry.ids, function (drafts) {
    for (var i = 0; i < drafts.length; i++) {
      var d = drafts[i];
      var tag = d.metadata && d.metadata[BAR_TAG] ? d.metadata[BAR_TAG] : null;
      var role = tag && tag.role ? tag.role : "";
      switch (role) {
        case "bar-bg":
          d.position = { x: bar.cx, y: bar.cy };
          d.points = roundedRectPoints(bar.width, bar.height, bar.radius, 24);
          d.visible = true;
          break;
        case "bar-fill":
          d.position = { x: bar.left + bar.fillW / 2, y: bar.cy };
          d.points = roundedRectPoints(bar.fillW, bar.height, Math.min(bar.radius, bar.fillW / 2), 16);
          if (d.style) d.style.fillColor = L.colorFill;
          d.visible = bar.ratio > 0;
          break;
        case "bar-text":
          if (!d.text) break;
          d.text.plainText = L.barText.text;
          d.text.style.fontSize = L.barText.font;
          d.text.width = L.barText.width;
          d.text.height = L.barText.height;
          d.position = { x: L.barText.x, y: L.barText.y };
          d.visible = L.textVisible;
          break;
        case "def": {
          var cd = findDef(L, tag.key);
          if (!cd) { d.visible = false; break; }
          d.points = circlePoints(cd.d, DEF_CIRCLE_SEGMENTS);
          d.position = { x: cd.x - cd.d / 2, y: cd.y - cd.d / 2 };
          d.visible = true;
          break;
        }
        case "def-text": {
          var cdt = findDef(L, tag.key);
          if (!cdt || !d.text) { d.visible = false; break; }
          d.text.plainText = cdt.text;
          d.text.style.fontSize = cdt.fontSize;
          d.text.width = cdt.d;
          d.text.height = cdt.d;
          d.position = { x: cdt.x - cdt.d / 2, y: cdt.y - cdt.d / 2 };
          d.visible = true;
          break;
        }
        case "ac-shield": {
          var sh = L.shield;
          if (!sh) { d.visible = false; break; }
          d.points = shieldPoints(sh.w, sh.h, 14);
          d.position = { x: sh.cx - sh.w / 2, y: sh.cy - sh.h / 2 };
          d.visible = true;
          break;
        }
        case "ac-text": {
          var sht = L.shield;
          if (!sht || !d.text) { d.visible = false; break; }
          d.text.plainText = sht.text;
          d.text.style.fontSize = sht.fontSize;
          d.text.width = sht.w;
          d.text.height = sht.h;
          d.position = { x: sht.cx - sht.w / 2, y: sht.cy - sht.h / 2 };
          d.visible = true;
          break;
        }
        default:
          break;
      }
    }
  });
}
async function removeBar(tokenId) {
  var entry = barEntries[tokenId];
  if (!entry) return;
  delete barEntries[tokenId];
  try {
    await OBR.scene.local.deleteItems(entry.ids);
  } catch (e) {  }
}

async function clearBars() {
  var ids = Object.keys(barEntries);
  for (var i = 0; i < ids.length; i++) await removeBar(ids[i]);
}

function scheduleBars() {
  if (barTimer) return;
  barTimer = setTimeout(function () {
    barTimer = null;
    void syncBars();
  }, 90);
}

async function sweepStaleBars() {
  if (barSwept) return;
  barSwept = true;
  try {
    if (!OBR.scene.local || typeof OBR.scene.local.getItems !== "function") return;
    var items = await OBR.scene.local.getItems();
    var stale = [];
    for (var i = 0; i < items.length; i++) {
      var tag = items[i].metadata ? items[i].metadata[BAR_TAG] : null;
      if (tag && !barEntries[items[i].id]) stale.push(items[i].id);
    }
    if (stale.length) {
      await OBR.scene.local.deleteItems(stale);
      pageLog("info", "清理了 " + stale.length + " 个上一次会话残留的血条 item");
    }
  } catch (e) {  }
}

async function syncBars() {
  if (barUnsupported) return;
  if (barBusy) { barAgain = true; return; }
  barBusy = true;
  try {
    if (!(await sceneReady())) { await clearBars(); return; }
    if (!barBuildersOk() || !OBR.scene.local || typeof OBR.scene.local.addItems !== "function") {
      barUnsupported = true;
      pageLog("err", "SDK 里没有 buildCurve / scene.local：token 血条不可用（其它功能不受影响）");
      return;
    }
    await sweepStaleBars();
    var viewer = await sceneViewer();
    var items = await OBR.scene.items.getItems();
    var dpi = await sceneDpi();
    var want = {};
    var order = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.type !== "IMAGE") continue;
      if (it.visible === false) continue; /* v2.5.8：隐藏 token 不画血条 */

      if (!hpBarEnabled(it)) continue;
      var hp = readHpMeta(it);
      if (!hp) continue;
      want[it.id] = { hp: hp, item: it };
      order.push(it.id);
    }
    var known = Object.keys(barEntries);
    for (var j = 0; j < known.length; j++) {
      if (!want[known[j]]) await removeBar(known[j]);
    }
    for (var k = 0; k < order.length; k++) {
      var id = order[k];
      var rec = want[id];
      var bounds = null;
      try {
        bounds = await OBR.scene.items.getItemBounds([id]);
      } catch (e) {
        continue;
      }
      if (!bounds || !bounds.center) continue;

      var isOwner = !!(viewer.id && rec.item.createdUserId === viewer.id);
      var hiddenForViewer = rec.hp.hide && viewer.role !== "GM";
      if (hiddenForViewer) { if (barEntries[id]) await removeBar(id); continue; }
      var exact = viewer.role === "GM" || isOwner || !rec.hp.locked;
      /* silhouette：非 GM / 非 owner 且 locked → 只画条，数字掩码，比例量化。 */
      var sil = !exact;
      var hpView = sil ? Object.assign({}, rec.hp, { cur: quantiseBarRatio(rec.hp.cur, rec.hp.max) * rec.hp.max }) : rec.hp;
      var L = barLayout(bounds, dpi, hpView, { exact: exact, threshold: viewer.threshold });
      if (sil && L.text) L.text = "?/??";
      var sig = barSig(rec.hp, L);
      var rolesKey = barRolesKey(L);
      var entry = barEntries[id];
      if (entry && entry.sig === sig && entry.rolesKey === rolesKey && !entry.force) continue;
      if (entry && entry.rolesKey === rolesKey && !entry.force) {
        try {
          await patchBar(entry, L);
          entry.sig = sig;
          continue;
        } catch (e2) {
          await removeBar(id);
        }
      } else if (entry) {

        await removeBar(id);
      }
      try {
        barEntries[id] = { ids: await addBar(id, L), sig: sig, rolesKey: rolesKey };
      } catch (e3) {
        pageLog("err", "画血条失败（" + id + "）：" + errText(e3));
      }
    }
  } catch (e) {
    pageLog("err", "同步 token 血条失败：" + errText(e));
  } finally {
    barBusy = false;
    if (barAgain) { barAgain = false; scheduleBars(); }
  }
}

async function watchLocalBars() {
  if (!OBR.scene.local || typeof OBR.scene.local.onChange !== "function") return;
  await attempt("订阅 scene.local.onChange（血条自愈）", function () {
    OBR.scene.local.onChange(function (items) {
      if (barBusy) return;
      var seen = {};
      for (var i = 0; i < items.length; i++) seen[items[i].id] = true;
      var ids = Object.keys(barEntries);
      for (var j = 0; j < ids.length; j++) {
        var own = barEntries[ids[j]].ids;
        for (var k = 0; k < own.length; k++) {
          if (!seen[own[k]]) {
            barEntries[ids[j]].force = true;
            scheduleBars();
            return;
          }
        }
      }
    });
  });
}

var INIT_MAX_ENTRIES = 40;
var INIT_LS_FALLBACK = "4enext/state/initiative";

function initInt(v, d) {
  return typeof v === "number" && isFinite(v) ? Math.round(v) : d;
}
function initNum(v, d) {
  return typeof v === "number" && isFinite(v) ? v : d;
}
function initClamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
function initPhase(v) {
  var s = String(v == null ? "" : v);
  return s === "preparing" || s === "combat" ? s : "idle";
}
function initTbOf(e) {
  return e && typeof e.tb === "number" && isFinite(e.tb) ? e.tb : 0.5;
}
