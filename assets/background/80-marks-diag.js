/* 4eNEXT to owlbear · background 分段：3.0 状态挂载 / 诊断快照（由 dev/build-background.mjs 按文件名顺序拼接；不要直接加载本段） */
/* =====================================================================
 * v3.0：状态挂载（Marked! 式 token 标签）
 *   · 配置存 room metadata[KEY_MARKS]（marks-core.js 的 schema；由 marks.html 保存）；
 *   · 挂载项 = 场景 TEXT item，metadata[KEY_MARK_ITEM] = {v,tokenId,labelId,name,direction,…}；
 *   · 本段只负责：右键入口 → 打开选择器；配置变化 / 启动时把已挂标签重排、失效清理。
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

function applyMarkTextDraft(d, m, layout, core) {
  void core;
  if (!d.text || typeof d.text !== "object") d.text = {};
  var t = d.text;
  t.type = "PLAIN";
  t.plainText = layout.name;
  t.width = layout.width;
  t.height = layout.height;
  t.style = Object.assign({}, t.style || {}, {
    padding: 0, fontFamily: "Roboto, sans-serif", fontSize: layout.fontSize, fontWeight: 600,
    textAlign: "CENTER", textAlignVertical: "MIDDLE",
    fillColor: layout.color, fillOpacity: layout.opacity,
    strokeColor: "#000000", strokeOpacity: 0.92, strokeWidth: layout.stroke, lineHeight: 1.05
  });
  d.name = "状态：" + layout.name;
  d.layer = "TEXT";
  d.locked = true;
  d.disableHit = true;
  d.visible = true;
  d.position = { x: layout.x, y: layout.y };
  d.attachedTo = String(m.tokenId || d.attachedTo || "");
  if (!d.metadata || typeof d.metadata !== "object") d.metadata = {};
  d.metadata[KEY_MARK_ITEM] = Object.assign({}, m, {
    v: 1, tokenId: String(m.tokenId || d.attachedTo || ""), labelId: String(layout.id || m.labelId || ""),
    name: layout.name, direction: layout.direction, color: layout.color,
    size: layout.fontSize, opacity: layout.opacity, stroke: layout.stroke, updatedAt: Date.now()
  });
}

async function readMarksConfigSafe(core) {
  try {
    var room = {}, scene = {};
    try { room = (await OBR.room.getMetadata()) || {}; } catch (eR) { room = {}; }
    try { scene = (await OBR.scene.getMetadata()) || {}; } catch (eS) { scene = {}; }
    var a = room[KEY_MARKS], b = scene[KEY_MARKS];
    var at = a && typeof a.updatedAt === "number" ? a.updatedAt : -1;
    var bt = b && typeof b.updatedAt === "number" ? b.updatedAt : -1;
    return core.normalizeMarksConfig(bt > at ? b : (a || b));
  } catch (e) { return core.defaultMarksConfig(); }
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

/** 把已挂的 TEXT item 按最新配置重排；标签被删除/停用或 token 不在了就清掉。 */
async function syncMarksScene() {
  if (marksSyncBusy) { marksSyncAgain = true; return; }
  marksSyncBusy = true;
  try {
    var core = await loadMarksCore();
    var cfg = await readMarksConfigSafe(core);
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
      if (!mit || mit.type !== "TEXT" || !mit.metadata) continue;
      var mm = mit.metadata[KEY_MARK_ITEM];
      if (!mm || typeof mm !== "object") continue;
      var tid = String(mm.tokenId || mit.attachedTo || "");
      if (!tid) continue;
      if (!groups[tid]) groups[tid] = [];
      groups[tid].push(mit);
    }
    var remove = [];
    var updates = [];
    var labelById = {};
    for (var li = 0; li < cfg.labels.length; li++) labelById[cfg.labels[li].id] = cfg.labels[li];
    for (var tokenId in groups) {
      if (!Object.prototype.hasOwnProperty.call(groups, tokenId)) continue;
      var token = tokens[tokenId];
      if (!token) continue;
      var seenLabel = {};
      var attachments = [];
      for (var gi = 0; gi < groups[tokenId].length; gi++) {
        var one = groups[tokenId][gi];
        var metaMark = one.metadata[KEY_MARK_ITEM];
        var lid = String(metaMark.labelId || "");
        var label = labelById[lid];
        if (!label || !label.active || seenLabel[lid]) continue;
        seenLabel[lid] = true;
        attachments.push({ item: one, label: label });
      }
      var ordered = cfg.labels.filter(function (l) { return l.active && seenLabel[l.id]; });
      var layoutList = core.layoutMarkLabels(token, ordered, cfg);
      var byLabel = {};
      for (var oi = 0; oi < ordered.length; oi++) byLabel[ordered[oi].id] = layoutList[oi];
      for (var ai = 0; ai < attachments.length; ai++) {
        var at = attachments[ai];
        var lay = byLabel[at.label.id];
        if (!lay) continue;
        updates.push({ id: String(at.item.id), meta: at.item.metadata[KEY_MARK_ITEM], layout: lay });
      }
    }
    var keep = {};
    for (var ui = 0; ui < updates.length; ui++) keep[updates[ui].id] = true;
    for (var k = 0; k < items.length; k++) {
      var del = items[k];
      if (!del || del.type !== "TEXT" || !del.metadata) continue;
      var dm = del.metadata[KEY_MARK_ITEM];
      if (!dm || typeof dm !== "object") continue;
      if (!keep[String(del.id)]) remove.push(String(del.id));
    }
    if (remove.length) {
      try { await OBR.scene.items.deleteItems(remove); } catch (eDel) { pageLog("warn", "清理失效状态标签失败：" + errText(eDel)); }
    }
    if (updates.length) {
      var byId = {};
      for (var u = 0; u < updates.length; u++) byId[updates[u].id] = updates[u];
      try {
        await OBR.scene.items.updateItems(Object.keys(byId), function (drafts) {
          for (var di = 0; di < drafts.length; di++) {
            var d = drafts[di];
            var up = d && byId[String(d.id)];
            if (!up) continue;
            applyMarkTextDraft(d, up.meta, up.layout, core);
          }
        });
      } catch (eUpd) { pageLog("warn", "重排状态标签失败：" + errText(eUpd)); }
    }
  } catch (eAll) {
    pageLog("warn", "同步状态挂载失败：" + errText(eAll));
  } finally {
    marksSyncBusy = false;
    if (marksSyncAgain) { marksSyncAgain = false; scheduleMarksSync(); }
  }
}

async function onMarksMenuClick(context) {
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
    var vp = await infoViewport();
    var size = { width: Math.min(430, Math.max(300, vp.width - 32)), height: Math.min(590, Math.max(360, vp.height - 48)) };
    var pos = clampInfoPos(Math.round((vp.width - size.width) / 2), Math.round((vp.height - size.height) / 2), size, vp);
    try { await OBR.popover.close(ID_MARKS_PICKER); } catch (eClose) { /* 忽略 */ }
    await OBR.popover.open(winPopoverOptions({ id: ID_MARKS_PICKER }, pos, size, url));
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
