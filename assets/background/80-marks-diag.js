/* 4eNEXT to owlbear · background 分段：3.1 状态挂载 / 诊断快照（由 dev/build-background.mjs 按文件名顺序拼接；不要直接加载本段） */
/* =====================================================================
 * v3.1.1：固定状态标签（Marked! 式嵌入式右键选择 + token 右上角两列圆角框 + 50% 黑底）
 *   · 固定 12 个 4E 状态，不再读取 room 配置页；
 *   · 每个状态 = 场景 CURVE 圆角框 + TEXT 文字，都 attachedTo token，metadata[KEY_MARK_ITEM]
 *     = {v:2,kind:"box"|"text",tokenId,labelId,name,color,…}；
 *   · 本段负责：右键入口（embed + popover fallback）、启动 / 变更时把已挂标签重排成固定两列，
 *     并给 3.0 的旧纯 TEXT 标签补上圆角框（保留旧标签、不用用户重新点）。
 *   · 选择器（marks-picker.html）自己增删场景 item；marks-core.js 保持纯函数可单测。
 * ===================================================================== */
var marksCorePromise = null;
function loadMarksCore() {
  if (!marksCorePromise) {
    /* 仅 Node 单测注入用（浏览器里没有这个全局）；避免测试去 import 线上 URL。 */
    if (typeof globalThis !== "undefined" && globalThis.__4eMarksCore) return Promise.resolve(globalThis.__4eMarksCore);
    var u = new URL("assets/marks-core.js?v=" + encodeURIComponent(PLUGIN_VERSION), location.href).href;
    marksCorePromise = import(u).catch(function (e) {
      marksCorePromise = null; /* 网络抖动失败后允许下次重试，不缓存 rejected promise */
      pageLog("warn", "状态模块加载失败：" + errText(e));
      throw e;
    });
  }
  return marksCorePromise;
}

function markKindOf(item, m) {
  if (m && (m.kind === "box" || m.kind === "text")) return m.kind;
  return item && item.type === "CURVE" ? "box" : "text";
}

function markMetaOf(tokenId, label, layout, kind, prev) {
  var base = prev && typeof prev === "object" ? prev : {};
  return Object.assign({}, base, {
    v: 2, kind: kind, tokenId: String(tokenId), labelId: String(label.id), name: label.name,
    color: layout.color, size: layout.fontSize, updatedAt: Date.now(),
    /* v3.1.4：布局签名 → token 被拖动 / 缩放后 scene.items.onChange 会触发重排；
     * 签名没变就跳过 updateItems，避免自己写回 → onChange → 再同步的死循环。 */
    layoutSig: JSON.stringify(layout)
  });
}

function applyMarkTextDraft(d, m, layout, core) {
  void core;
  if (!d.text || typeof d.text !== "object") d.text = {};
  var t = d.text;
  t.type = "PLAIN";
  t.plainText = layout.name;
  t.width = layout.width;
  t.height = layout.height;
  t.style = Object.assign({}, t.style || {}, {
    padding: 0, fontFamily: "Roboto, sans-serif", fontSize: layout.fontSize, fontWeight: 700,
    textAlign: "CENTER", textAlignVertical: "MIDDLE",
    fillColor: layout.color, fillOpacity: 1,
    strokeColor: "#000000", strokeOpacity: 0, strokeWidth: 0, lineHeight: 1.0
  });
  d.name = "状态：" + layout.name;
  d.layer = "TEXT";
  d.locked = true;
  d.disableHit = true;
  d.visible = true;
  d.position = { x: layout.textX, y: layout.textY };
  d.attachedTo = String(m.tokenId || d.attachedTo || "");
  if (!d.metadata || typeof d.metadata !== "object") d.metadata = {};
  d.metadata[KEY_MARK_ITEM] = markMetaOf(m.tokenId || d.attachedTo || "", { id: layout.id, name: layout.name }, layout, "text", m);
}

function applyMarkBoxDraft(d, m, layout, core) {
  d.points = core.roundedRectPoints(layout.width, layout.height, layout.radius, 24);
  d.position = { x: layout.x, y: layout.y };
  d.style = Object.assign({}, d.style || {}, {
    fillColor: layout.boxFillColor, fillOpacity: layout.boxFillOpacity,
    strokeColor: layout.color, strokeOpacity: layout.boxStrokeOpacity,
    strokeWidth: layout.borderWidth, tension: 0, closed: true
  });
  d.name = "状态框：" + layout.name;
  d.layer = "TEXT";
  d.locked = true;
  d.disableHit = true;
  d.visible = true;
  d.attachedTo = String(m.tokenId || d.attachedTo || "");
  if (!d.metadata || typeof d.metadata !== "object") d.metadata = {};
  d.metadata[KEY_MARK_ITEM] = markMetaOf(m.tokenId || d.attachedTo || "", { id: layout.id, name: layout.name }, layout, "box", m);
}

function buildMarkTextItem(token, label, layout) {
  return buildText()
    .plainText(label.name).textType("PLAIN").textAlign("CENTER").textAlignVertical("MIDDLE")
    .fontFamily("Roboto, sans-serif").fontSize(layout.fontSize).fontWeight(700)
    .fillColor(layout.color).fillOpacity(1)
    .strokeColor("#000000").strokeOpacity(0).strokeWidth(0)
    .lineHeight(1.0).padding(0).width(layout.width).height(layout.height)
    .position({ x: layout.textX, y: layout.textY })
    .layer("TEXT").attachedTo(String(token.id)).locked(true).disableHit(true).visible(true)
    .disableAutoZIndex(true).zIndex(20000)
    .disableAttachmentBehavior(["ROTATION", "SCALE"])
    .metadata({ [KEY_MARK_ITEM]: markMetaOf(token.id, label, layout, "text", null) })
    .build();
}

function buildMarkBoxItem(token, label, layout, core) {
  return buildCurve()
    .points(core.roundedRectPoints(layout.width, layout.height, layout.radius, 24))
    .position({ x: layout.x, y: layout.y })
    .tension(0).closed(true)
    .fillColor(layout.boxFillColor).fillOpacity(layout.boxFillOpacity)
    .strokeColor(layout.color).strokeOpacity(layout.boxStrokeOpacity).strokeWidth(layout.borderWidth)
    .layer("TEXT").attachedTo(String(token.id)).locked(true).disableHit(true).visible(true)
    .disableAutoZIndex(true).zIndex(19990)
    .disableAttachmentBehavior(["ROTATION", "SCALE"])
    .metadata({ [KEY_MARK_ITEM]: markMetaOf(token.id, label, layout, "box", null) })
    .build();
}

/** 3.1 固定状态表（忽略 room 里旧版 3.0 保存的配置，避免用户旧设置把新排版弄乱）。 */
function readMarksConfigSafe(core) {
  return core.defaultMarksConfig();
}

var marksSyncBusy = false;
var marksSyncAgain = false;
var marksSyncTimer = 0;
function scheduleMarksSync() {
  if (marksSyncTimer) return;
  marksSyncTimer = setTimeout(function () {
    marksSyncTimer = 0;
    void syncMarksScene();
  }, 260);
}

/**
 * 把已挂的状态按固定 2 列右上角方案重排（框内 50% 黑底；让开左侧防御数字）：
 *   · v2 的圆角框 + 文字保留并同步样式；
 *   · v1 的纯 TEXT 旧标签保留原 item，补一个圆角框，并把文字挪到正确的中轴位置；
 *   · 已没有对应状态的旧状态、重复项或 token 不在场景 → 清理。
 */
async function syncMarksScene() {
  if (marksSyncBusy) { marksSyncAgain = true; return; }
  marksSyncBusy = true;
  try {
    var core = await loadMarksCore();
    var cfg = core.defaultMarksConfig();
    var markDpi = 150;
    try { markDpi = await sceneDpi(); } catch (eDpi) { markDpi = 150; }
    var items = [];
    try { items = await OBR.scene.items.getItems(); } catch (eItems) { items = []; }
    var tokens = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it && it.type === "IMAGE" && it.id) tokens[String(it.id)] = it;
    }
    var groups = {};
    for (var j = 0; j < items.length; j++) {
      var mit = items[j];
      if (!mit || (mit.type !== "TEXT" && mit.type !== "CURVE") || !mit.metadata) continue;
      var m = mit.metadata[KEY_MARK_ITEM];
      if (!m || typeof m !== "object") continue;
      var tid = String(m.tokenId || mit.attachedTo || "");
      if (!tid) continue;
      if (!groups[tid]) groups[tid] = [];
      groups[tid].push(mit);
    }
    var known = {};
    var fixed = core.fixedStatusLabels();
    for (var fi = 0; fi < fixed.length; fi++) known[fixed[fi].id] = { id: fixed[fi].id, name: fixed[fi].name, color: fixed[fi].color };

    var remove = [];
    var updates = [];
    var additions = [];
    for (var tokenId in groups) {
      if (!Object.prototype.hasOwnProperty.call(groups, tokenId)) continue;
      var group = groups[tokenId];
      var token = tokens[tokenId];
      if (!token) { for (var ri = 0; ri < group.length; ri++) remove.push(String(group[ri].id)); continue; }
      var attached = {};
      for (var gi = 0; gi < group.length; gi++) {
        var gm = group[gi].metadata[KEY_MARK_ITEM];
        var glid = String(gm.labelId || "");
        if (known[glid]) attached[glid] = true;
      }
      var ordered = core.labelsForAttached(cfg, Object.keys(attached));
      /* v3.1.2：必须用 OBR getItemBounds 的真实 bounds（token.width*scale 在真机上可能只有 1/3 大，
       * 旧法导致状态块既偏左又偏低、压住左侧防御数字）。拿不到 bounds 时才退回 token 自身。 */
      var markBounds = null;
      try { markBounds = await OBR.scene.items.getItemBounds([String(tokenId)]); } catch (eBounds) { markBounds = null; }
      var layoutToken = (markBounds && markBounds.center) ? Object.assign({}, token, { bounds: markBounds }) : token;
      var layouts = core.layoutMarkLabels(layoutToken, ordered, cfg, markDpi);
      var layById = {};
      for (var oi = 0; oi < ordered.length; oi++) layById[ordered[oi].id] = layouts[oi];
      var picked = {};
      for (var li = 0; li < group.length; li++) {
        var item = group[li];
        var im = item.metadata[KEY_MARK_ITEM];
        var lid = String(im.labelId || "");
        if (!layById[lid]) { remove.push(String(item.id)); continue; }
        var kind = markKindOf(item, im);
        if (!picked[lid]) picked[lid] = { text: null, box: null };
        if (picked[lid][kind]) { remove.push(String(item.id)); continue; }
        picked[lid][kind] = item;
      }
      for (var oi2 = 0; oi2 < ordered.length; oi2++) {
        var ol = ordered[oi2];
        var lay = layById[ol.id];
        var wantSig = JSON.stringify(lay);
        var pair = picked[ol.id] || { text: null, box: null };
        if (pair.text) {
          if (String(pair.text.metadata[KEY_MARK_ITEM].layoutSig || "") !== wantSig) {
            updates.push({ id: String(pair.text.id), kind: "text", label: ol, layout: lay, meta: pair.text.metadata[KEY_MARK_ITEM] });
          }
        } else additions.push(buildMarkTextItem(token, ol, lay));
        if (pair.box) {
          if (String(pair.box.metadata[KEY_MARK_ITEM].layoutSig || "") !== wantSig) {
            updates.push({ id: String(pair.box.id), kind: "box", label: ol, layout: lay, meta: pair.box.metadata[KEY_MARK_ITEM] });
          }
        } else additions.push(buildMarkBoxItem(token, ol, lay, core));
      }
    }
    if (remove.length) {
      try { await OBR.scene.items.deleteItems(remove); } catch (eDel) { pageLog("warn", "清理失效状态标签失败：" + errText(eDel)); }
    }
    if (updates.length) {
      var byId = {};
      for (var ui = 0; ui < updates.length; ui++) byId[updates[ui].id] = updates[ui];
      try {
        await OBR.scene.items.updateItems(Object.keys(byId), function (drafts) {
          for (var di = 0; di < drafts.length; di++) {
            var d = drafts[di];
            var up = d && byId[String(d.id)];
            if (!up) continue;
            if (up.kind === "box") applyMarkBoxDraft(d, up.meta, up.layout, core);
            else applyMarkTextDraft(d, up.meta, up.layout, core);
          }
        });
      } catch (eUpd) { pageLog("warn", "重排状态标签失败：" + errText(eUpd)); }
    }
    if (additions.length) {
      try { await OBR.scene.items.addItems(additions); } catch (eAdd) { pageLog("warn", "补状态圆角框 / 标签失败：" + errText(eAdd)); }
    }
  } catch (eAll) {
    pageLog("warn", "同步状态挂载失败：" + errText(eAll));
  } finally {
    marksSyncBusy = false;
    if (marksSyncAgain) { marksSyncAgain = false; scheduleMarksSync(); }
  }
}

/**
 * 右键 onClick 的 popover 兜底（桌面端勾选菜单项会先展开 embed；移动端等没有 embed 时走这里）。
 * anchorElementId 由 OBR.contextMenu 的第二个参数给出（与 Marked! 同一个用法）。
 * 权限在页面里还会再校验一次；此处先挡一次并给出中文提示。
 */
async function onMarksMenuClick(context, anchorElementId) {
  try {
    var picked = context && Array.isArray(context.items) ? context.items.filter(function (it) { return it && it.type === "IMAGE" && it.id; }) : [];
    if (!picked.length) { notify("没有读到选中的图片 token", "WARNING"); return; }
    var role = "", pid = "";
    try { role = await OBR.player.getRole(); } catch (eRole) { role = ""; }
    try { pid = await OBR.player.getId(); } catch (eId) { pid = ""; }
    if (role !== "GM") {
      for (var i = 0; i < picked.length; i++) {
        if (!pid || !picked[i].createdUserId || picked[i].createdUserId !== pid) {
          notify("只能给自己创建的 token 挂状态；别人的 token 请让城主操作", "WARNING");
          return;
        }
      }
    }
    var ids = picked.map(function (it) { return String(it.id); });
    var url = URL_MARKS_PICKER + "?tokens=" + encodeURIComponent(ids.join(",")) + "&v=" + encodeURIComponent(PLUGIN_VERSION);
    try { await OBR.popover.close(ID_MARKS_PICKER); } catch (eClose) { /* 忽略 */ }
    if (anchorElementId) {
      /* Marked! / OBR v3：把 popover 锚到刚点击的菜单项，视觉上就是原位展开的子菜单（不跳独立窗口）。 */
      await OBR.popover.open({ id: ID_MARKS_PICKER, url: url, width: 300, height: 256, anchorElementId: anchorElementId });
    } else {
      var vp = await infoViewport();
      var size = { width: Math.min(320, Math.max(260, vp.width - 32)), height: Math.min(320, Math.max(240, vp.height - 48)) };
      var pos = clampInfoPos(Math.round((vp.width - size.width) / 2), Math.round((vp.height - size.height) / 2), size, vp);
      await OBR.popover.open(winPopoverOptions({ id: ID_MARKS_PICKER }, pos, size, url));
    }
    pageLog("info", "状态选择器已打开 tokens=" + ids.length);
  } catch (e) {
    stepFail("打开状态选择器", e);
  }
}

/* =====================================================================
 * v3.0（B7）：一键诊断快照（设置页通过本地广播 CH_DIAG_GET 问，后台回 CH_DIAG_DATA）
 * ===================================================================== */
async function buildDiagSnapshot() {
  var role = "", pid = "";
  try { role = await OBR.player.getRole(); } catch (eRole) { role = ""; }
  try { pid = await OBR.player.getId(); } catch (eId) { pid = ""; }
  var roomMeta = {}, sceneMeta = {}, sceneItems = [];
  try { roomMeta = (await OBR.room.getMetadata()) || {}; } catch (eR) { roomMeta = {}; }
  try { sceneMeta = (await OBR.scene.getMetadata()) || {}; } catch (eS) { sceneMeta = {}; }
  try { sceneItems = (await OBR.scene.items.getItems()) || []; } catch (eI) { sceneItems = []; }
  function keysOf(meta, store) {
    var out = [];
    for (var k in meta) {
      if (!Object.prototype.hasOwnProperty.call(meta, k)) continue;
      var n = 0;
      try { n = roomByteLen(JSON.stringify(meta[k])); } catch (eN) { n = 0; }
      out.push({ key: k, store: store, bytes: n });
    }
    return out;
  }
  var keys = keysOf(roomMeta, "room").concat(keysOf(sceneMeta, "scene"));
  keys.sort(function (a, b) { return b.bytes - a.bytes; });
  var entries = initEntriesFromItems(sceneItems);
  var cb = initCombatNorm(sceneMeta[KEY_COMBAT] || roomMeta[KEY_COMBAT]);
  var cardsBox = roomMeta[KEY_CARDS];
  var cardsCount = cardsBox && Array.isArray(cardsBox.cards) ? cardsBox.cards.length : 0;
  var wins = [];
  for (var w in winOpen) if (Object.prototype.hasOwnProperty.call(winOpen, w) && winOpen[w]) wins.push(w);
  return {
    app: "4eNEXT to Owlbear", version: PLUGIN_VERSION,
    generatedAt: new Date().toISOString(),
    userAgent: (typeof navigator !== "undefined" && navigator.userAgent) ? navigator.userAgent : "",
    role: role, playerId: pid, roomId: initRoomId(),
    room: {
      bytes: roomByteLen(JSON.stringify(roomMeta || {})),
      keys: keys.slice(0, 30), cards: cardsCount,
      initiativeEntries: entries.length,
      combat: { phase: cb.phase, round: cb.round, surprise: cb.surprise, activeId: cb.activeId, migratedAt: cb.migratedAt },
      sceneItems: (sceneItems || []).length
    },
    windows: wins,
    logs: LOG_RING.slice(-LOG_RING_MAX)
  };
}

async function onDiagGet(ev) {
  var d = ev && ev.data !== undefined ? ev.data : ev;
  var reqId = d && d.reqId ? String(d.reqId) : "";
  try {
    var snap = await buildDiagSnapshot();
    if (reqId) snap.reqId = reqId;
    await OBR.broadcast.sendMessage(CH_DIAG_DATA, snap, { destination: "LOCAL" });
  } catch (e) {
    pageLog("warn", "生成诊断快照失败：" + errText(e));
  }
}
