/* 4eNEXT to owlbear · background 分段：独立窗口 / 血条窗租约 / 先攻条（由 dev/build-background.mjs 按文件名顺序拼接；不要直接加载本段） */
var WINS = {

  panel: { id: ID_PANEL, url: URL_PANEL, width: 960, height: 660 },

  initiative: { id: ID_INIT_WIN, url: URL_INITIATIVE + "?view=list", width: 880, height: 640 },

  dice: { id: ID_DICE_WIN, url: URL_DICE, width: 320, height: 620 },

  diceHistory: { id: ID_DICE_HIST, url: URL_DICE_HIST, width: 300, height: 240 },

  settings: { id: ID_SETTINGS_WIN, url: URL_SETTINGS, width: 860, height: 620 },

  marks: { id: ID_MARKS, url: URL_MARKS, width: 580, height: 660 },

  hpEdit: { id: ID_HP_EDIT, url: URL_HP_EDIT, width: HPE_W, height: HPE_H },

  portalEdit: { id: ID_PORTAL_EDIT, url: URL_PORTAL_EDIT, width: PORTAL_EDIT_W, height: PORTAL_EDIT_H },

  portalDest: { id: ID_PORTAL_DEST, url: URL_PORTAL_DEST, width: PORTAL_DEST_W, height: PORTAL_DEST_H }
};

var winOpen = {};
var winOpenedAt = {};

var winDragWanted = {};
var winDragBusy = false;

/* ---- 2. 独立窗口：WINS 注册 / 尺寸夹紧 / 位置记忆 / 拖动 ---- */
function winDef(name) {
  return WINS[name] || null;
}

function winSize(def, vp) {
  var availW = (vp && vp.width > 0 ? vp.width : def.width) - WIN_MARGIN * 2;
  var availH = (vp && vp.height > 0 ? vp.height : def.height) - WIN_MARGIN * 2;
  return {
    width: Math.round(Math.min(def.width, Math.max(240, availW))),
    height: Math.round(Math.min(def.height, Math.max(220, availH)))
  };
}

function winDefaultPos(name, size, vp) {
  var vw = vp && vp.width > 0 ? vp.width : size.width + WIN_MARGIN * 2;
  var vh = vp && vp.height > 0 ? vp.height : size.height + WIN_MARGIN * 2;
  var base = clampInfoPos(
    (vw - size.width) / 2,
    Math.max(WIN_MARGIN, (vh - size.height) * 0.35),
    size, vp
  );
  if (name !== "diceHistory") return base;
  var st = winOpen["dice"];
  var g = st && st.geom ? st.geom : null;
  if (!g) return base;
  var gap = 12;
  var spots = [
    { left: g.left + g.width + gap, top: g.top },
    { left: g.left - size.width - gap, top: g.top },
    { left: g.left, top: g.top + g.height + gap },
    { left: g.left, top: g.top - size.height - gap }
  ];
  for (var i = 0; i < spots.length; i++) {
    var one = spots[i];
    if (one.left < WIN_MARGIN || one.top < WIN_MARGIN) continue;
    if (one.left + size.width > vw - WIN_MARGIN || one.top + size.height > vh - WIN_MARGIN) continue;
    return { left: Math.round(one.left), top: Math.round(one.top) };
  }
  return base;
}

function readWinPosMap() {
  try {
    var raw = localStorage.getItem(WIN_POS_KEY);
    if (!raw) return {};
    var box = JSON.parse(raw);
    if (!box || typeof box !== "object") return {};
    var src = box.pos && typeof box.pos === "object" ? box.pos : box;
    var out = {};
    for (var k in src) {
      if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
      var one = src[k];
      if (!one || typeof one !== "object") continue;
      if (typeof one.left !== "number" || typeof one.top !== "number") continue;
      if (!isFinite(one.left) || !isFinite(one.top)) continue;
      out[k] = { left: one.left, top: one.top };
    }
    return out;
  } catch (e) {
    return {};
  }
}

function readWinPos(name) {
  if (!name) return null;
  return readWinPosMap()[name] || null;
}

function writeWinPos(name, pos) {
  if (!name || !pos) return;
  try {
    var map = readWinPosMap();
    map[name] = { left: Math.round(pos.left), top: Math.round(pos.top) };
    safeLocalSet(WIN_POS_KEY, JSON.stringify({ v: 1, pos: map }));
  } catch (e) {  }
}

function clearWinPos(name) {
  if (!name) return;
  try {
    var map = readWinPosMap();
    delete map[name];
    if (!Object.keys(map).length) localStorage.removeItem(WIN_POS_KEY);
    else safeLocalSet(WIN_POS_KEY, JSON.stringify({ v: 1, pos: map }));
  } catch (e) {  }
}

function winPopoverOptions(def, pos, size, url) {
  return {
    id: def.id,
    url: url,
    width: size.width,
    height: size.height,
    anchorReference: "POSITION",
    anchorPosition: { left: pos.left, top: pos.top },
    anchorOrigin: { horizontal: "LEFT", vertical: "TOP" },
    transformOrigin: { horizontal: "LEFT", vertical: "TOP" },
    hidePaper: true,
    disableClickAway: true
  };
}

/** v2.5.8：窗口页 HTML 自身也带缓存，打开 URL 统一补 ?v=<PLUGIN_VERSION>（已有 v= 不重复）。 */
function withWindowVersion(url) {
  var u = String(url || "");
  if (/[?&]v=[^&]*/.test(u)) return u;
  return u + (u.indexOf("?") >= 0 ? "&" : "?") + "v=" + encodeURIComponent(PLUGIN_VERSION);
}
function b64urlEncode(str) {
  try {
    var bytes = new TextEncoder().encode(str);
    var bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  } catch (e) { return ""; }
}
function diceFxUrl(payload) {
  var data = b64urlEncode(JSON.stringify(payload));
  return withWindowVersion(URL_EFFECT + "?data=" + encodeURIComponent(data));
}
async function openDiceFx(payload) {
  if (!payload || !payload.id) return false;
  if (diceFxSeen[payload.id]) return false;
  diceFxSeen[payload.id] = Date.now();
  setTimeout(function () { delete diceFxSeen[payload.id]; }, 5000);
  return runDiceFx(payload);
}
/* v2.5.8（照 Full Suite dice/index.ts）：**不排队、不计数**，每次投掷直接开唯一 id 的 modal，
 * 由 effect 页自己关；这里只保留 6s 兜底 close，避免页面异常时留下透明层。
 * 旧实现「队列上限 2 + 3200ms 定时器 + active 计数」在高频投掷时会让动画排队/丢失。 */
async function runDiceFx(payload) {
  var id = NS + "/dice-fx-" + payload.id;
  var url = diceFxUrl(payload);
  try {
    if (!OBR.modal || typeof OBR.modal.open !== "function") return false;
    await OBR.modal.open({ id: id, url: url, fullScreen: true, hideBackdrop: true, hidePaper: true, disablePointerEvents: true });
    diceFxOpen[payload.id] = { id: id, timer: setTimeout(function () {
      try { void OBR.modal.close(id); } catch (e) { /* 忽略 */ }
      delete diceFxOpen[payload.id];
    }, 6000) };
    pageLog("info", "dice fx open roll=" + payload.id + " total=" + payload.total);
    return true;
  } catch (e) {
    pageLog("err", "dice fx open 失败：" + errText(e));
    return false;
  }
}
function closeDiceFx(filter) {
  var f = filter || {};
  for (var rid in diceFxOpen) {
    if (!Object.prototype.hasOwnProperty.call(diceFxOpen, rid)) continue;
    if (f.rollId && rid !== f.rollId) continue;
    var rec = diceFxOpen[rid];
    if (rec.timer) clearTimeout(rec.timer);
    try { void OBR.modal.close(rec.id); } catch (e) { /* 忽略 */ }
    delete diceFxOpen[rid];
  }
}
function readWinSize(name) {
  try {
    var raw = localStorage.getItem(WIN_SIZE_PREFIX + name);
    if (!raw) return null;
    var o = JSON.parse(raw);
    var w = Math.round(Number(o && o.w)), h = Math.round(Number(o && o.h));
    if (w > 0 && h > 0) return { width: w, height: h };
  } catch (e) { /* 忽略 */ }
  return null;
}
function writeWinSize(name, w, h) {
  try { safeLocalSet(WIN_SIZE_PREFIX + name, JSON.stringify({ w: Math.round(w), h: Math.round(h) })); } catch (e) { /* 忽略 */ }
}
async function onWinResize(ev) {
  var d = ev && ev.data ? ev.data : ev;
  if (!d || d.name == null) return;
  var name = String(d.name);
  var st = winOpen[name];
  if (!st) return;
  var def = winDef(name);
  if (!def) return;
  var vp = await infoViewport();
  var minW = name === "diceHistory" ? 300 : 200;
  var minH = name === "diceHistory" ? 200 : 150;
  var maxW = Math.max(minW, Math.round(vp.width * 0.9));
  var maxH = Math.max(minH, Math.round(vp.height * 0.9));
  var w = Math.max(minW, Math.min(maxW, Math.round(Number(d.w) || def.width)));
  var h = Math.max(minH, Math.min(maxH, Math.round(Number(d.h) || def.height)));
  if (name === "hpEdit") {
    /* v2.5.8：血条编辑窗高度固定（内容只有 126px），拉高只会露出黑色空底。 */
    h = HPE_H;
    w = Math.max(400, Math.min(560, w));
  }
  var geom = st.geom || {};
  var left = geom.left != null ? geom.left : 12;
  var top = geom.top != null ? geom.top : 12;
  var pos = clampInfoPos(left, top, { width: w, height: h }, vp);
  try {
    await OBR.popover.open(winPopoverOptions(def, pos, { width: w, height: h }, geom.url || def.url));
  } catch (e) {
    pageLog("err", "win resize 重开失败：" + errText(e));
    return;
  }
  winOpen[name] = { geom: { left: pos.left, top: pos.top, width: w, height: h, url: geom.url || def.url, vp: { width: vp.width, height: vp.height } }, drag: null, timer: null };
  if (name !== "hpEdit") writeWinSize(name, w, h);
  pageLog("info", "win resize name=" + name + " w=" + w + " h=" + h);
}
async function openWin(name, urlOverride) {
  var def = winDef(name);
  if (!def) throw new Error("未知窗口：" + name);
  /* v2.5.8：内存状态可能过期（iframe 已关但 winOpen 还在）。先探测真实 popover。 */
  if (winOpen[name]) {
    var alive = true;
    if (OBR.popover && typeof OBR.popover.getWidth === "function") {
      try { var w = await OBR.popover.getWidth(def.id); alive = typeof w === "number" && w > 0; } catch (eProbe) { alive = false; }
    }
    if (!alive) {
      pageLog("info", "窗口状态过期，清理后重开：" + name);
      delete winOpen[name];
      try { await OBR.popover.close(def.id); } catch (eClr) { /* 忽略 */ }
    }
  }
  var url = withWindowVersion(typeof urlOverride === "string" && urlOverride ? urlOverride : def.url);
  pageLog("info", "openWin name=" + name + " fromWins=" + !!winOpen[name] + " url=" + url);
  var vp = await infoViewport();
  var size = winSize(def, vp);
  var mem = readWinSize(name);
  if (name === "hpEdit") {
    /* v2.5.8：血条窗高度固定，历史被拉高的尺寸不再沿用（否则一打开就是大片黑底）。 */
    mem = null;
    try { localStorage.removeItem("4enext/win-size/hpEdit"); } catch (eClr) { /* 忽略 */ }
  }
  if (mem) size = { width: Math.min(mem.width, Math.round(vp.width * 0.9)), height: Math.min(mem.height, Math.round(vp.height * 0.9)) };
  var saved = readWinPos(name);
  var pos = saved ? clampInfoPos(saved.left, saved.top, size, vp) : winDefaultPos(name, size, vp);
  if (!saved && name === "dice") pos = clampInfoPos(12, 96, size, vp);
  pageLog("info", "openWin pos=" + pos.left + "," + pos.top + " size=" + size.width + "x" + size.height + " vp=" + vp.width + "x" + vp.height);
  await OBR.popover.open(winPopoverOptions(def, pos, size, url));
  winOpenedAt[name] = Date.now();
  if (OBR.popover && typeof OBR.popover.getWidth === "function") {
    setTimeout(function () {
      try {
        var pw = OBR.popover.getWidth(def.id);
        if (pw && typeof pw.then === "function") pw.then(function (w) { pageLog("info", "openWin after name=" + name + " width=" + w); }).catch(function () { pageLog("info", "openWin after name=" + name + " width=err"); });
      } catch (eW) { pageLog("info", "openWin after name=" + name + " width=throw"); }
    }, 200);
  }
  winOpen[name] = {
    geom: {
      left: pos.left, top: pos.top, width: size.width, height: size.height,
      url: url, vp: { width: vp.width, height: vp.height }
    },
    drag: null,
    timer: null
  };
  return true;
}

async function closeWin(name) {
  pageLog("info", "closeWin name=" + name + " source=closeWin");
  var st = winOpen[name];
  if (st && st.timer) { clearTimeout(st.timer); st.timer = null; }
  delete winOpen[name];
  if (name === "portalDest") portalDestOpen = false;
  if (name === "portalEdit") portalEditItemId = "";
  var def = winDef(name);
  if (!def) return;
  try { await OBR.popover.close(def.id); } catch (e) {  }
}

async function closeWinById(name, source) {
  pageLog("info", "closeWinById name=" + name + " source=" + (source || "broadcast") + " winOpen=" + !!winOpen[name]);
  var def = name === "info" ? { id: ID_INFO } : winDef(name);
  if (!def) return false;
  if (name === "info") {
    /* v1.8.5：用户手动 ✕ 关掉速览 → 记住这枚 token，选中不变之前不再自动弹回（修「莫名其妙跳出来」）。 */
    if (infoItemId) infoAutoPopped[infoItemId] = true;
    infoOpen = false;
    infoItemId = null;
    infoCardId = null;
    infoGeom = null;
    /* v1.8.9：关窗清掉目标租约，下次打开重新分配 session。 */
    resetInfoTarget();
  } else {
    var st = winOpen[name];
    if (st && st.timer) { clearTimeout(st.timer); st.timer = null; }
    delete winOpen[name];
    /* v1.8.1：手动 ✕ 关掉血条编辑窗后，别再对同一个选中 token 自动弹（要再改就右键「编辑血条」）。 */
    if (name === "hpEdit" && hpEditTarget.itemId) hpAutoPopped[hpEditTarget.itemId] = true;
    /* v1.9.2：用户 ✕ 关掉骰子记录窗口 → 本次会话不再自动打开。 */
    if (name === "diceHistory") markDiceHistClosed(true);
    if (name === "dice") markDiceClosed(true);
  }
  try { await OBR.popover.close(def.id); } catch (e) {  }
  try { if (OBR.modal && typeof OBR.modal.close === "function") await OBR.modal.close(def.id); } catch (e2) {  }
  pageLog("info", "窗口 ✕（后台兜底）：" + name);
  return true;
}

function onWinClose(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  if (!data || data.op !== "close-win" || typeof data.name !== "string") return;
  try {
    pageLog("info", "CH_WIN_CLOSE data=" + JSON.stringify(data) + " from=" +
      (ev && (ev.playerId || ev.connectionId || "?")) + " winOpen=" + Object.keys(winOpen).join(","));
  } catch (eLog) { /* 忽略 */ }
  /* v2.5.8：刚打开 1.5s 内忽略关闭广播（旧 iframe / launcher 收尾误发）；只有页面 ✕ 也在这之后才有效。 */
  var age = winOpenedAt[data.name] ? Date.now() - winOpenedAt[data.name] : Infinity;
  if (age < 1500) {
    pageLog("info", "win close ignore（刚打开）name=" + data.name + " age=" + age);
    return;
  }
  if (winOpenedAt[data.name] && typeof data.at === "number" && data.at < winOpenedAt[data.name]) {
    pageLog("info", "win close ignore（旧广播）name=" + data.name);
    return;
  }
  void closeWinById(data.name, "broadcast");
}

async function resetWin(name) {
  if (!winOpen[name] || !winOpen[name].geom) return;
  var def = winDef(name);
  var vp = await infoViewport();
  var size = winSize(def, vp);
  var mem = readWinSize(name);
  if (mem) size = { width: Math.min(mem.width, Math.round(vp.width * 0.9)), height: Math.min(mem.height, Math.round(vp.height * 0.9)) };
  var pos = winDefaultPos(name, size, vp);
  var url = winOpen[name].geom ? winOpen[name].geom.url : def.url;
  try {
    await OBR.popover.open(winPopoverOptions(def, pos, size, url));
    winOpen[name].geom = {
      left: pos.left, top: pos.top, width: size.width, height: size.height,
      url: url, vp: { width: vp.width, height: vp.height }
    };
    winOpen[name].drag = null;
    pageLog("info", "窗口 " + name + " 已回到默认位置");
  } catch (e) {
    stepFail("把窗口 " + name + " 移回默认位置", e);
  }
}

function queueWinDrag(name, pos) {
  var st = winOpen[name];
  if (!st || !st.geom) return;
  winDragWanted[name] = {
    pos: { left: pos.left, top: pos.top },
    size: { width: st.geom.width, height: st.geom.height },
    url: st.geom.url
  };
  void pumpWinDrag();
}

async function pumpWinDrag() {
  if (winDragBusy) return;
  winDragBusy = true;
  try {
    while (true) {
      var names = Object.keys(winDragWanted);
      if (!names.length) break;
      var name = names[0];
      var job = winDragWanted[name];
      delete winDragWanted[name];
      var def = winDef(name);
      var st = winOpen[name];
      if (!def || !st) continue;
      try {
        await OBR.popover.open(winPopoverOptions(def, job.pos, job.size, job.url));
        st.geom.left = job.pos.left;
        st.geom.top = job.pos.top;
      } catch (e) {
        pageLog("err", "拖动窗口 " + name + " 失败：" + errText(e));
      }
    }
  } finally {
    winDragBusy = false;
    if (Object.keys(winDragWanted).length) void pumpWinDrag();
  }
}

function touchWinDrag(name) {
  var st = winOpen[name];
  if (!st) return;
  if (st.timer) clearTimeout(st.timer);
  st.timer = setTimeout(function () {
    st.timer = null;
    if (!st.drag) return;
    if (st.drag.moved && st.geom) writeWinPos(name, st.geom);
    st.drag = null;
  }, WIN_DRAG_IDLE_MS);
}

function endWinDrag(name) {
  var st = winOpen[name];
  if (!st) return;
  if (st.timer) { clearTimeout(st.timer); st.timer = null; }
  st.drag = null;
}

/* v2.5.8：拖动改用「start 时最新视口 + 本轮 base/size」模型（照 Full Suite panelDrag/panelLayout）。
 * 旧实现用 st.geom.vp（打开窗口时的快照）clamp，视口变大后向下拖会卡在旧下限。 */
async function beginWinDrag(name, st) {
  var vp = await infoViewport();
  if (!(vp.width > 0 && vp.height > 0)) vp = st.geom.vp && st.geom.vp.width > 0 ? st.geom.vp : lastVp;
  var size = { width: st.geom.width, height: st.geom.height };
  var pos = clampInfoPos(st.geom.left, st.geom.top, size, vp);
  st.geom.vp = { width: vp.width, height: vp.height };
  if (pos.left !== st.geom.left || pos.top !== st.geom.top) {
    st.geom.left = pos.left;
    st.geom.top = pos.top;
    try {
      var def = winDef(name);
      if (def) await OBR.popover.open(winPopoverOptions(def, pos, size, st.geom.url));
    } catch (e) {  }
  }
  st.drag = {
    base: { left: st.geom.left, top: st.geom.top },
    vp: { width: vp.width, height: vp.height },
    size: size,
    moved: false
  };
}

async function onWinDrag(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  if (!data || typeof data.phase !== "string") return;
  var name = String(data.win == null ? "" : data.win);
  var st = winOpen[name];

  if (!st || !st.geom) return;

  if (data.phase === "reset") {
    clearWinPos(name);
    st.drag = null;
    st._dragReady = null;
    if (st.timer) { clearTimeout(st.timer); st.timer = null; }
    void resetWin(name);
    return;
  }

  var dx = typeof data.dx === "number" && isFinite(data.dx) ? data.dx : 0;
  var dy = typeof data.dy === "number" && isFinite(data.dy) ? data.dy : 0;

  if (data.phase === "start" || !st.drag) {
    st.drag = null;
    /* start 时只 await 一次最新视口（move 帧不再 await，避免卡顿）。 */
    var ready = beginWinDrag(name, st);
    st._dragReady = ready;
    try { await ready; } catch (e0) { st._dragReady = null; }
    st._dragReady = null;
    touchWinDrag(name);
    if (data.phase === "start") return;
    if (!st.drag) return;
  }

  if (Math.abs(dx) > 1 || Math.abs(dy) > 1) st.drag.moved = true;

  if (!st.drag.moved) {
    if (data.phase === "end") endWinDrag(name);
    return;
  }

  var target = clampInfoPos(st.drag.base.left + dx, st.drag.base.top + dy, st.drag.size, st.drag.vp);
  queueWinDrag(name, target);
  touchWinDrag(name);

  if (data.phase === "end") {
    writeWinPos(name, target);
    /* end 时刷新一次视口，供下次拖动 / 后续 clamp 使用。 */
    try {
      var vpEnd = await infoViewport();
      if (vpEnd.width > 0 && vpEnd.height > 0) st.geom.vp = { width: vpEnd.width, height: vpEnd.height };
    } catch (e1) {  }
    endWinDrag(name);
  }
}
async function reclampWins(vpArg) {
  var names = Object.keys(winOpen);
  if (!names.length) return;
  var vp = vpArg && vpArg.width > 0 && vpArg.height > 0 ? vpArg : await infoViewport();
  for (var i = 0; i < names.length; i++) {
    var name = names[i];
    var def = winDef(name);
    var st = winOpen[name];
    if (!def || !st || !st.geom) continue;
    var size = winSize(def, vp);
    var pos = clampInfoPos(st.geom.left, st.geom.top, size, vp);
    if (pos.left === st.geom.left && pos.top === st.geom.top &&
      size.width === st.geom.width && size.height === st.geom.height) continue;
    try {
      await OBR.popover.open(winPopoverOptions(def, pos, size, st.geom.url));
      st.geom = {
        left: pos.left, top: pos.top, width: size.width, height: size.height,
        url: st.geom.url, vp: { width: vp.width, height: vp.height }
      };
    } catch (e) {  }
  }
}

async function openPanel(where) {
  try {
    await openWin("panel");
    stepOk((where || "面板") + "：已打开（独立窗口）");
    return true;
  } catch (e) {
    stepFail("打开角色卡面板（" + (where || "入口") + "）", e);
    try {
      await OBR.modal.open({ id: ID_PANEL, url: URL_PANEL, fullScreen: true });
      stepOk("面板窗口打不开，已改用全屏 modal");
      return true;
    } catch (e2) {
      stepFail("改用全屏 modal 也失败", e2);
      try {
        await OBR.action.open();
        stepOk("面板打开失败，已改用左上角 action 弹窗");
        return true;
      } catch (e3) {
        stepFail("改用 action 弹窗也失败", e3);
        return false;
      }
    }
  }
}

async function openWinOrNotify(name, where) {
  try {
    await openWin(name);
    stepOk((where || name) + "：已打开");
    return true;
  } catch (e) {
    stepFail("打开窗口（" + (where || name) + "）", e);
    return false;
  }
}

function diceHistoryIsOpen() {
  return !!winOpen["diceHistory"];
}

function markDiceHistoryAlive() {
  if (winOpen["diceHistory"]) return;
  winOpen["diceHistory"] = { geom: null, drag: null, timer: null, external: true };
}

async function diceHistoryAlive() {
  if (!diceHistoryIsOpen()) return false;
  var st = winOpen["diceHistory"];
  if (st && !st.geom) return true;
  try {
    if (OBR.popover && typeof OBR.popover.getWidth === "function") {
      await OBR.popover.getWidth(ID_DICE_HIST);
      return true;
    }
  } catch (e) {
    delete winOpen["diceHistory"];
    pageLog("info", "记录窗口已经不在（状态跟丢）→ 下次命令直接重开");
    return false;
  }
  return true;
}

function winWait(ms) {
  return new Promise(function (r) { setTimeout(r, ms); });
}

function rectOverlapRatio(a, b) {
  if (!a || !b) return 0;
  var x1 = Math.max(a.left, b.left);
  var y1 = Math.max(a.top, b.top);
  var x2 = Math.min(a.left + a.width, b.left + b.width);
  var y2 = Math.min(a.top + a.height, b.top + b.height);
  var iw = Math.max(0, x2 - x1);
  var ih = Math.max(0, y2 - y1);
  var area = Math.max(1, a.width * a.height);
  return (iw * ih) / area;
}

async function adoptDiceHistory(data) {
  var w = typeof data.width === "number" && data.width > 0 ? data.width : WINS.diceHistory.width;
  var h = typeof data.height === "number" && data.height > 0 ? data.height : WINS.diceHistory.height;
  var left = typeof data.left === "number" && isFinite(data.left) ? data.left : WIN_MARGIN;
  var top = typeof data.top === "number" && isFinite(data.top) ? data.top : WIN_MARGIN;
  var vp = await infoViewport();
  var size = { width: w, height: h };
  var rect = { left: left, top: top, width: w, height: h };
  /* v1.9.2：记录窗口「点了没反应」——如果和骰子窗口重叠超过 30%，挪到骰子窗口旁边再打开。 */
  var diceGeom = winOpen["dice"] && winOpen["dice"].geom ? winOpen["dice"].geom : null;
  var moved = false;
  if (diceGeom && rectOverlapRatio(rect, diceGeom) > 0.3) {
    var gap = 12;
    var candidates = [
      { left: diceGeom.left - w - gap, top: diceGeom.top },
      { left: diceGeom.left, top: diceGeom.top + diceGeom.height + gap },
      { left: diceGeom.left, top: diceGeom.top - h - gap },
      { left: WIN_MARGIN, top: WIN_MARGIN }
    ];
    for (var i = 0; i < candidates.length; i++) {
      var one = candidates[i];
      var clamped = clampInfoPos(one.left, one.top, size, vp);
      if (rectOverlapRatio({ left: clamped.left, top: clamped.top, width: w, height: h }, diceGeom) <= 0.3) {
        left = clamped.left;
        top = clamped.top;
        moved = true;
        break;
      }
      if (i === candidates.length - 1) {
        left = clamped.left;
        top = clamped.top;
        moved = true;
      }
    }
  }
  winOpen["diceHistory"] = {
    geom: {
      left: left, top: top, width: w, height: h,
      url: URL_DICE_HIST, vp: { width: vp.width, height: vp.height }
    },
    drag: null,
    timer: null,
    external: true
  };
  if (moved) {
    try {
      await OBR.popover.open(winPopoverOptions(WINS.diceHistory, { left: left, top: top }, size, URL_DICE_HIST));
    } catch (e) {
      pageLog("err", "记录窗口挪位后重开失败：" + errText(e));
    }
  }
  pageLog("info", "hist 直开 at " + Math.round(left) + "," + Math.round(top) + " " + w + "x" + h +
    (moved ? "（与骰子窗口重叠，已挪开）" : ""));
}

async function forceOpenDiceHistory() {
  pageLog("info", "记录窗口未能由骰子窗口打开 → 先关掉骰子窗口，再由后台开一次");
  if (winOpen["dice"]) {
    try {
      await closeWin("dice");
    } catch (e) {
      pageLog("err", "关掉骰子窗口失败：" + errText(e));
    }
  }
  await winWait(160);
  if (diceHistoryIsOpen()) return true;
  return openDiceHistory();
}

function broadcastDiceHistState() {
  var payload = { open: diceHistoryIsOpen(), at: Date.now() };
  try {
    var p1 = OBR.broadcast.sendMessage(CH_DICE_HIST_STATE, payload, { destination: "LOCAL" });
    if (p1 && typeof p1.catch === "function") p1.catch(function () {  });
  } catch (e) {  }
  try {
    var p2 = OBR.broadcast.sendMessage(CH_DICE_HIST_STATE, payload, { destination: "REMOTE" });
    if (p2 && typeof p2.catch === "function") p2.catch(function () {  });
  } catch (e2) {  }
}

async function openDiceHistory() {
  if (diceHistoryIsOpen()) return true;
  var lastErr = null;
  for (var tries = 0; tries < 2; tries++) {
    if (tries) await winWait(160);
    try {
      await openWin("diceHistory");
      stepOk("骰子记录窗口：已打开" + (tries ? "（重试成功）" : ""));
      return true;
    } catch (e) {
      lastErr = e;
    }
  }
  stepFail("打开骰子记录窗口（可以先关掉骰子窗口，再点一次「记录窗口」）", lastErr);
  return false;
}

async function closeDiceHistory() {
  if (!diceHistoryIsOpen()) return;
  try {
    await closeWin("diceHistory");
    stepOk("骰子记录窗口：已关闭");
  } catch (e) {
    stepFail("关闭骰子记录窗口", e);
  }
}

async function onDiceHistCmd(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  var op = data && typeof data.op === "string" ? data.op : "toggle";
  try {
    if (op === "ready") {
      markDiceHistoryAlive();
      pageLog("ok", "骰子记录窗口：页面已就绪（握手）");
    } else if (op === "close") {
      await closeDiceHistory();
    } else if (op === "open") {
      await openDiceHistory();
    } else if (op === "adopt") {

      await adoptDiceHistory(data);
    } else if (op === "force-open") {

      await forceOpenDiceHistory();
    } else if (await diceHistoryAlive()) {
      await closeDiceHistory();
    } else {
      await openDiceHistory();
    }
  } catch (e) {
    pageLog("err", "骰子记录窗口命令失败：" + errText(e));
    stepFail("记录窗口命令（" + op + "）", e);
  }
  broadcastDiceHistState();
}

var hpEditSession = "";
var hpEditTarget = { session: "", version: 0, itemId: null, pending: false };

var hpAutoSel = null;
var hpAutoPopped = {};
/* v1.8.5：自动弹速览的「手动关过」记忆（与 hpAutoPopped 对称）。
 * 用户点 ✕ 关掉某 token 的速览后，选中不变之前任何 onChange 都不再自动弹回；
 * 选中变化（selId !== hpAutoSel）时清空，允许重新自动弹一次；工具栏 / 右键手动入口不受影响。 */
var infoAutoPopped = {};

function newHpEditSession() {
  try {
    if (typeof crypto !== "undefined" && crypto && typeof crypto.randomUUID === "function") {
      return String(crypto.randomUUID());
    }
  } catch (e) {  }
  return "hpe-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

/* ---- 3. 血条编辑窗：target / ready / saved 三个频道 + 版本租约 ---- */
function publishHpEditTarget(itemId, pending) {
  var id = typeof itemId === "string" && itemId ? itemId : null;
  var pend = !!pending;
  if (hpEditTarget.itemId === id && hpEditTarget.pending === pend) return Promise.resolve();
  if (!hpEditSession) hpEditSession = newHpEditSession();
  hpEditTarget = {
    session: hpEditSession,
    version: hpEditTarget.version + 1,
    itemId: id,
    pending: pend
  };
  return sendHello(CH_HP_EDIT_TARGET, hpEditTarget);
}

/* v2.5.8：单窗常驻的 ack 等待（照 info 的 700ms 模式，这里 600ms）。
 * 页面收到 target → commit 未保存输入 → load → 回 CH_HP_EDIT_ACK {session,version,itemId}。 */
var hpEditAckWait = null;
function waitHpEditAck(session, version, itemId, ms) {
  return new Promise(function (resolve) {
    if (hpEditAckWait) {
      clearTimeout(hpEditAckWait.timer);
      var old = hpEditAckWait.resolve;
      hpEditAckWait = null;
      if (old) old(false);
    }
    var waiter = { session: session, version: version, itemId: itemId, timer: 0, resolve: resolve };
    waiter.timer = setTimeout(function () {
      if (hpEditAckWait !== waiter) return;
      hpEditAckWait = null;
      resolve(false);
    }, ms);
    hpEditAckWait = waiter;
  });
}
function onHpEditAck(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  var waiter = hpEditAckWait;
  if (!waiter) return;
  if (!data || data.session !== waiter.session || data.itemId !== waiter.itemId) return;
  if (typeof data.version !== "number" || data.version < waiter.version) return;
  clearTimeout(waiter.timer);
  hpEditAckWait = null;
  waiter.resolve(true);
}

async function openHpEdit(itemId) {
  if (!itemId) {
    notify("没有读到要编辑的 token，右键请对着一个图片 token 再试", "WARNING");
    return false;
  }
  hpAutoPopped[itemId] = true;
  if (winOpen["hpEdit"] && hpEditTarget.itemId === itemId && !hpEditTarget.pending) return true;
  if (!hpEditSession) hpEditSession = newHpEditSession();
  /* v2.5.8：窗口已挂载 → 不重开 iframe；广播 target 换目标，等页面 ack；600ms 没 ack 兜底重开一次。 */
  if (winOpen["hpEdit"]) {
    var expectVersion = hpEditTarget.version + 1;
    var ackP = waitHpEditAck(hpEditSession, expectVersion, itemId, 600);
    await publishHpEditTarget(itemId, true);
    var acked = await ackP;
    if (acked) {
      await publishHpEditTarget(itemId, false);
      pageLog("info", "血条编辑窗：切换目标（单窗常驻，不重开）→ " + itemId);
      return true;
    }
    pageLog("warn", "血条编辑窗切换目标 600ms 无 ack → 兜底关闭重开一次");
    try { await closeWin("hpEdit"); } catch (e0) { pageLog("err", "血条编辑窗兜底关闭失败：" + errText(e0)); }
  }
  var url = URL_HP_EDIT + "?item=" + encodeURIComponent(itemId) +
    "&session=" + encodeURIComponent(hpEditSession);
  try {
    await publishHpEditTarget(itemId, true);
    await openWin("hpEdit", url);
    await publishHpEditTarget(itemId, false);
    stepOk("血条编辑窗已打开：" + itemId);
    return true;
  } catch (e) {

    stepFail("打开血条编辑窗", e);
    return false;
  }
}

function onHpEditReady(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  var session = data && typeof data.session === "string" ? data.session : "";
  if (session && session !== hpEditSession) return;
  void sendHello(CH_HP_EDIT_TARGET, hpEditTarget);
}

function onHpEditSaved(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  var itemId = data && typeof data.itemId === "string" ? data.itemId : "";
  if (!itemId) return;
  /* v1.8.1：保存完就不再对同一个选中 token 自动弹编辑窗（否则 items.onChange 会把窗关掉再弹一次）。 */
  hpAutoPopped[itemId] = true;
  scheduleBars();
  stepOk("血条编辑窗已保存：" + itemId);
}

/* v2.5.8：编辑窗「钉住」偏好（默认关）——钉住后选中变化 / 取消选中不自动关窗。 */
function hpEditPinned() {
  try { return localStorage.getItem("4enext/hp-edit/pinned") === "1"; } catch (e) { return false; }
}

/* v2.5.8：编辑窗「重绘」→ 丢掉这张 token 的血条缓存，下一次 scheduleBars 强制重建（环 / 盾 / 徽记）。 */
function onHpRepaint(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  var itemId = data && typeof data.itemId === "string" ? data.itemId : "";
  if (!itemId) return;
  var entry = barEntries[itemId];
  if (entry) entry.force = true;
  scheduleBars();
  stepOk("血条已重绘：" + itemId);
}

var stripOpen = false;

var stripGeom = null;
var stripDragTimer = null;
var stripDragWanted = null;
var stripDragBusy = false;
