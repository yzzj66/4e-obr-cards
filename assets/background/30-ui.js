/* 4eNEXT to owlbear · background 分段：右键菜单 / 绑定闭环 / 状态入口 / 速览目标租约（由 dev/build-background.mjs 按文件名顺序拼接；不要直接加载本段） */
/* ---- 4. 先攻条：三档高度 / 折叠药丸 / 拖动 / 命令频道 ---- */
function stripHeightFor(phase) {
  if (phase === "combat") return STRIP_H_COMBAT;
  if (phase === "preparing") return STRIP_H_PREPARING;
  return STRIP_H_IDLE;
}

function stripWidthFor(vp) {
  var avail = vp && vp.width > 0 ? vp.width - STRIP_SIDE_MARGIN * 2 : STRIP_EXPANDED_W;
  return Math.round(Math.max(STRIP_MIN_EXPANDED_W, Math.min(STRIP_EXPANDED_W, avail)));
}

var STRIP_H_ALLOWED = [STRIP_H_IDLE, STRIP_H_PREPARING, STRIP_H_COMBAT];
function snapStripSize(w, h) {
  if (w === STRIP_COLLAPSED_W && h === STRIP_COLLAPSED_H) {
    return { width: STRIP_COLLAPSED_W, height: STRIP_COLLAPSED_H };
  }
  var height = STRIP_H_ALLOWED.indexOf(h) >= 0 ? h : STRIP_H_IDLE;
  return { width: stripWidthFor(stripGeom ? stripGeom.vp : null), height: height };
}

function readStripOffset() {
  try {
    var raw = localStorage.getItem(STRIP_POS_KEY);
    if (!raw) return { dx: 0, dy: 0 };
    var box = JSON.parse(raw);
    if (!box || typeof box !== "object") return { dx: 0, dy: 0 };
    return {
      dx: typeof box.dx === "number" && isFinite(box.dx) ? box.dx : 0,
      dy: typeof box.dy === "number" && isFinite(box.dy) ? box.dy : 0
    };
  } catch (e) {
    return { dx: 0, dy: 0 };
  }
}

function writeStripOffset(dx, dy) {
  try {
    safeLocalSet(STRIP_POS_KEY, JSON.stringify({ v: 1, dx: Math.round(dx), dy: Math.round(dy) }));
  } catch (e) {  }
}

function clearStripOffset() {
  try { localStorage.removeItem(STRIP_POS_KEY); } catch (e) {  }
}

function stripPosFor(dx, dy, size, vp) {
  var vw = vp && vp.width > 0 ? vp.width : 0;
  var vh = vp && vp.height > 0 ? vp.height : 0;
  var cx = Math.round((vw > 0 ? vw : size.width + STRIP_SIDE_MARGIN * 2) / 2) + Math.round(dx);
  var top = STRIP_TOP_OFFSET + Math.round(dy);
  if (vw > 0) {
    var half = size.width / 2;
    cx = Math.min(Math.max(cx, Math.round(STRIP_SIDE_MARGIN + half)), Math.round(vw - STRIP_SIDE_MARGIN - half));
  }
  if (vh > 0) top = Math.min(Math.max(top, 0), Math.max(0, Math.round(vh - size.height - STRIP_SIDE_MARGIN)));
  return { left: cx, top: top };
}

function stripPopoverOptions(size, pos) {
  return {
    id: ID_STRIP,
    url: URL_INITIATIVE,
    width: size.width,
    height: size.height,
    anchorReference: "POSITION",

    anchorPosition: { left: pos.left, top: pos.top },
    anchorOrigin: { horizontal: "CENTER", vertical: "TOP" },
    transformOrigin: { horizontal: "CENTER", vertical: "TOP" },

    disableClickAway: true,

    hidePaper: true
  };
}

function stripCollapsedPref() {
  try { return localStorage.getItem(STRIP_COLLAPSED_KEY) === "1"; } catch (e) { return false; }
}

async function openStrip() {
  var vp = await infoViewport();

  var size = stripCollapsedPref()
    ? { width: STRIP_COLLAPSED_W, height: STRIP_COLLAPSED_H }
    : (stripOpen && stripGeom
      ? { width: stripGeom.width, height: stripGeom.height }
      : { width: stripWidthFor(vp), height: STRIP_H_IDLE });
  var offset = readStripOffset();
  var pos = stripPosFor(offset.dx, offset.dy, size, vp);

  stripGeom = {
    left: pos.left, top: pos.top, width: size.width, height: size.height,
    offset: { dx: pos.left - Math.round((vp.width || 0) / 2), dy: pos.top - STRIP_TOP_OFFSET },
    vp: { width: vp.width, height: vp.height }
  };
  try {
    await OBR.popover.open(stripPopoverOptions(size, pos));
  } catch (e) {
    stripGeom = null;
    throw e;
  }
  stripOpen = true;

  var pending = stripGeom && stripGeom.pendingSize ? stripGeom.pendingSize : null;
  if (stripGeom) stripGeom.pendingSize = null;
  if (pending && (pending.width !== size.width || pending.height !== size.height)) {
    void resizeStrip(pending.width, pending.height);
  }

  markStripClosed(false);
  return true;
}

async function openStripOrNotify(where) {
  try {
    await openStrip();
    stepOk((where || "先攻条") + "：已打开");
    return true;
  } catch (e) {
    stepFail("打开先攻条（" + (where || "入口") + "）", e);
    return false;
  }
}

async function closeStrip() {
  if (stripDragTimer) { clearTimeout(stripDragTimer); stripDragTimer = null; }
  stripDragWanted = null;
  stripOpen = false;
  stripGeom = null;
  try { await OBR.popover.close(ID_STRIP); } catch (e) {  }
}

/* v2.5.8：关闭状态用 sessionStorage（刷新/重进房间恢复自动打开）；
 * 测试环境没有 sessionStorage 时回退 localStorage。旧的 localStorage 值不再作为真机判据。 */
function closedFlagGet(key) {
  try { if (typeof sessionStorage !== "undefined") return sessionStorage.getItem(key) === "1"; } catch (e) { /* 忽略 */ }
  try { return localStorage.getItem(key) === "1"; } catch (e2) { return false; }
}
function closedFlagSet(key, on) {
  try {
    if (typeof sessionStorage !== "undefined") {
      if (on) sessionStorage.setItem(key, "1");
      else sessionStorage.removeItem(key);
      return;
    }
  } catch (e) { /* 忽略 */ }
  try {
    if (on) safeLocalSet(key, "1");
    else localStorage.removeItem(key);
  } catch (e2) { /* 忽略 */ }
}

function stripAutostartOn() {
  try { return localStorage.getItem(STRIP_AUTOSTART_KEY) !== "0"; } catch (e) { return true; }
}

function stripClosedThisSession() {
  /* v2.5.8：关掉只是「本页面会话」，刷新/重进房间应重新自动打开。 */
  return closedFlagGet(STRIP_CLOSED_KEY);
}

function markStripClosed(on) {
  closedFlagSet(STRIP_CLOSED_KEY, on);
}

function diceAutostartOn() {
  try { return localStorage.getItem(DICE_AUTOSTART_KEY) !== "0"; } catch (e) { return true; }
}
function diceClosedThisSession() {
  return closedFlagGet(DICE_CLOSED_KEY);
}
function markDiceClosed(on) {
  closedFlagSet(DICE_CLOSED_KEY, on);
}
async function maybeAutoOpenDice(where) {
  if (winOpen["dice"]) return false;
  if (!diceAutostartOn()) { pageLog("info", "进入房间自动打开骰子：跳过（设置关）"); return false; }
  if (diceClosedThisSession()) { pageLog("info", "进入房间自动打开骰子：跳过（用户关闭过）"); return false; }
  if (!(await sceneReady())) return false;
  var ok = await openWinOrNotify("dice", where || "进入房间自动打开骰子");
  pageLog("info", "进入房间自动打开骰子：" + (ok ? "已打开" : "未打开"));
  return ok;
}

async function maybeAutoOpenStrip(where) {
  if (stripOpen) return false;
  if (!stripAutostartOn()) return false;
  if (stripClosedThisSession()) return false;
  if (!(await sceneReady())) return false;
  return openStripOrNotify(where || "进入房间自动打开先攻条");
}

/* v1.9.2：骰子记录窗口的自动打开（与先攻条同一套口径：偏好默认开、本次会话关过就不再开）。 */
function diceHistAutostartOn() {
  try { return localStorage.getItem(DICE_HIST_AUTOSTART_KEY) !== "0"; } catch (e) { return true; }
}
function diceHistClosedThisSession() {
  return closedFlagGet(DICE_HIST_CLOSED_KEY);
}
function markDiceHistClosed(on) {
  try {
    if (on) safeLocalSet(DICE_HIST_CLOSED_KEY, "1");
    else localStorage.removeItem(DICE_HIST_CLOSED_KEY);
  } catch (e) {  }
}
async function maybeAutoOpenDiceHistory() {
  if (diceHistoryIsOpen()) return false;
  if (!diceHistAutostartOn()) return false;
  if (diceHistClosedThisSession()) return false;
  if (!(await sceneReady())) return false;
  var ok = await openDiceHistory();
  if (ok) pageLog("info", "进入房间自动打开骰子记录窗口");
  return ok;
}

async function resetStrip() {
  if (!stripOpen || !stripGeom) return;
  clearStripOffset();
  var vp = await infoViewport();
  var size = { width: stripGeom.width, height: stripGeom.height };
  var pos = stripPosFor(0, 0, size, vp);
  stripGeom.left = pos.left;
  stripGeom.top = pos.top;
  stripGeom.vp = { width: vp.width, height: vp.height };
  stripGeom.offset = { dx: 0, dy: 0 };
  try {
    await OBR.popover.open(stripPopoverOptions(size, pos));
  } catch (e) {
    stepFail("先攻条回到顶部中间", e);
  }
  pageLog("info", "先攻条已回到顶部中间");
}

function queueStripDrag(want) {
  stripDragWanted = want;
  void pumpStripDrag();
}

async function pumpStripDrag() {
  if (stripDragBusy) return;
  stripDragBusy = true;
  try {
    while (stripDragWanted) {
      var job = stripDragWanted;
      stripDragWanted = null;
      if (!stripOpen || !stripGeom) break;
      var vp = await infoViewport();
      var size = { width: stripGeom.width, height: stripGeom.height };
      var pos = stripPosFor(job.dx, job.dy, size, vp);

      stripGeom.left = pos.left;
      stripGeom.top = pos.top;
      stripGeom.vp = { width: vp.width, height: vp.height };
      stripGeom.offset = {
        dx: pos.left - Math.round((vp.width || 0) / 2),
        dy: pos.top - STRIP_TOP_OFFSET
      };
      try {
        await OBR.popover.open(stripPopoverOptions(size, pos));
      } catch (e) {

      }
    }
  } finally {
    stripDragBusy = false;
    if (stripDragWanted) void pumpStripDrag();
  }
}

function touchStripDrag() {
  if (stripDragTimer) clearTimeout(stripDragTimer);
  stripDragTimer = setTimeout(function () {
    stripDragTimer = null;
    if (stripGeom && stripGeom.offset) writeStripOffset(stripGeom.offset.dx, stripGeom.offset.dy);
  }, WIN_DRAG_IDLE_MS);
}

function onStripDrag(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  if (!data || typeof data.phase !== "string") return;
  if (!stripOpen || !stripGeom) return;
  if (data.phase === "reset") {
    if (stripDragTimer) { clearTimeout(stripDragTimer); stripDragTimer = null; }
    void resetStrip();
    return;
  }
  var dx = typeof data.dx === "number" && isFinite(data.dx) ? data.dx : 0;
  var dy = typeof data.dy === "number" && isFinite(data.dy) ? data.dy : 0;
  if (data.phase === "start") {
    stripGeom.base = stripGeom.offset || readStripOffset();
    touchStripDrag();
    return;
  }
  if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && data.phase !== "end") return;
  var base = stripGeom.base || stripGeom.offset || { dx: 0, dy: 0 };
  queueStripDrag({ dx: base.dx + dx, dy: base.dy + dy });
  touchStripDrag();
  if (data.phase === "end") {

    setTimeout(function () {
      if (!stripGeom || !stripGeom.offset) return;
      writeStripOffset(stripGeom.offset.dx, stripGeom.offset.dy);
      stripGeom.base = null;
      if (stripDragTimer) { clearTimeout(stripDragTimer); stripDragTimer = null; }
    }, 60);
  }
}

async function reclampStrip(vpArg) {
  if (!stripOpen || !stripGeom) return;
  var vp = vpArg && vpArg.width > 0 && vpArg.height > 0 ? vpArg : await infoViewport();
  var size = { width: stripGeom.width, height: stripGeom.height };
  var off = stripGeom.offset || readStripOffset();
  var pos = stripPosFor(off.dx, off.dy, size, vp);
  if (pos.left === stripGeom.left && pos.top === stripGeom.top) return;

  stripGeom.left = pos.left;
  stripGeom.top = pos.top;
  stripGeom.vp = { width: vp.width, height: vp.height };
  stripGeom.offset = {
    dx: pos.left - Math.round((vp.width || 0) / 2),
    dy: pos.top - STRIP_TOP_OFFSET
  };
  try {
    await OBR.popover.open(stripPopoverOptions(size, pos));
  } catch (e) {

  }
}

async function resizeStrip(width, height) {
  if (!stripOpen || !stripGeom) return;
  var vp = await infoViewport();
  var off = stripGeom.offset || { dx: 0, dy: 0 };
  var size = { width: width, height: height };
  var pos = stripPosFor(off.dx, off.dy, size, vp);
  stripGeom.width = width;
  stripGeom.height = height;
  stripGeom.left = pos.left;
  stripGeom.top = pos.top;
  stripGeom.vp = { width: vp.width, height: vp.height };
  stripGeom.offset = {
    dx: pos.left - Math.round((vp.width || 0) / 2),
    dy: pos.top - STRIP_TOP_OFFSET
  };
  try {
    await OBR.popover.open(stripPopoverOptions(size, pos));
  } catch (e) {
    stepFail("先攻条改尺寸", e);
  }
}

function onStripCmd(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  if (!data || typeof data.op !== "string") return;
  if (data.op === "list") {
    void openWinOrNotify("initiative", "先攻列表");
    return;
  }

  if (data.op === "close") { markStripClosed(true); void closeStrip(); return; }
  if (data.op === "size") {
    if (!stripGeom) return;
    var w = typeof data.width === "number" && isFinite(data.width) ? Math.round(data.width) : stripGeom.width;
    var h = typeof data.height === "number" && isFinite(data.height) ? Math.round(data.height) : stripGeom.height;

    var snapped = snapStripSize(w, h);
    if (snapped.width === stripGeom.width && snapped.height === stripGeom.height) return;
    if (!stripOpen) {

      stripGeom.pendingSize = snapped;
      return;
    }
    void resizeStrip(snapped.width, snapped.height);
  }
}

var buttonOpen = false;
async function openButton() {
  var w = 0, h = 0;
  if (!OBR.viewport || typeof OBR.viewport.getWidth !== "function") {
    throw new Error("SDK 没有 OBR.viewport.getWidth（SDK 版本不匹配？）");
  }
  w = await OBR.viewport.getWidth();
  h = await OBR.viewport.getHeight();
  await OBR.popover.open({
    id: ID_BUTTON,
    url: URL_BUTTON,
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    anchorReference: "POSITION",
    anchorPosition: { left: w - RIGHT_OFFSET, top: h - BOTTOM_OFFSET },
    anchorOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" },
    transformOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" },
    hidePaper: true,
    disableClickAway: true
  });
  buttonOpen = true;
}

async function closeButton() {
  try { await OBR.popover.close(ID_BUTTON); } catch (e) {  }
  buttonOpen = false;
}

/* v2.5.8：移植 Full Suite viewportAnchor —— OBR SDK **没有 viewport.onChange**，
 * 所以用后台 500ms 轮询 getWidth/getHeight；变化时回调（按钮重锚 + 窗口 reclamp）。
 * 只在有监听者时跑；读失败退避 2s；首读只记 baseline 不触发。 */
var vpAnchorTimer = null;
var vpAnchorListeners = [];
var vpAnchorVw = 0;
var vpAnchorVh = 0;
var vpAnchorBusy = false;
var vpAnchorFailUntil = 0;

async function readViewportSize() {
  if (!OBR.viewport || typeof OBR.viewport.getWidth !== "function" || typeof OBR.viewport.getHeight !== "function") return null;
  try {
    var arr = await Promise.allSettled([OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
    if (!arr[0] || arr[0].status !== "fulfilled" || !arr[1] || arr[1].status !== "fulfilled") return null;
    var w = arr[0].value, h = arr[1].value;
    if (!(typeof w === "number" && w > 0 && typeof h === "number" && h > 0)) return null;
    return { width: w, height: h };
  } catch (e) {
    return null;
  }
}

async function pollViewportAnchor() {
  if (typeof document !== "undefined" && document.hidden) return false; /* v2.5.8：后台标签页跳过 */
  if (vpAnchorBusy) return false;
  if (!vpAnchorListeners.length) {
    if (vpAnchorTimer) { clearInterval(vpAnchorTimer); vpAnchorTimer = null; }
    return false;
  }
  if (Date.now() < vpAnchorFailUntil) return false;
  vpAnchorBusy = true;
  try {
    var vp = await readViewportSize();
    if (!vp) { vpAnchorFailUntil = Date.now() + 2000; return false; }
    lastVp = { width: vp.width, height: vp.height };
    if (!(vpAnchorVw > 0 && vpAnchorVh > 0)) {
      vpAnchorVw = vp.width;
      vpAnchorVh = vp.height;
      return false;
    }
    if (vp.width === vpAnchorVw && vp.height === vpAnchorVh) return false;
    vpAnchorVw = vp.width;
    vpAnchorVh = vp.height;
    pageLog("info", "viewport " + vp.width + "×" + vp.height + " → 重锚按钮/窗口");
    for (var i = 0; i < vpAnchorListeners.length; i++) {
      try { await vpAnchorListeners[i](vp); } catch (e) { /* 单个监听者失败不影响其它 */ }
    }
    return true;
  } finally {
    vpAnchorBusy = false;
  }
}

function installViewportAnchor() {
  if (!vpAnchorTimer) {
    vpAnchorTimer = setInterval(function () { void pollViewportAnchor(); }, 500);
  }
  /* 后台 iframe 能拿到 window.resize / visualViewport.resize 的话再加一层即时触发（拿不到忽略）。 */
  try {
    if (typeof window !== "undefined" && typeof window.addEventListener === "function" && !window.__4eVpResizeBound) {
      window.__4eVpResizeBound = true;
      window.addEventListener("resize", function () { void pollViewportAnchor(); });
    }
    if (typeof window !== "undefined" && window.visualViewport && typeof window.visualViewport.addEventListener === "function" && !window.__4eVpVvBound) {
      window.__4eVpVvBound = true;
      window.visualViewport.addEventListener("resize", function () { void pollViewportAnchor(); });
    }
  } catch (e) { /* 忽略 */ }
}

function stopViewportAnchor() {
  if (vpAnchorTimer) { clearInterval(vpAnchorTimer); vpAnchorTimer = null; }
}

function addViewportAnchorListener(cb) {
  if (typeof cb !== "function") return function () {};
  vpAnchorListeners.push(cb);
  installViewportAnchor();
  return function () {
    var i = vpAnchorListeners.indexOf(cb);
    if (i >= 0) vpAnchorListeners.splice(i, 1);
    if (!vpAnchorListeners.length && vpAnchorTimer) {
      clearInterval(vpAnchorTimer);
      vpAnchorTimer = null;
    }
  };
}

/** 按给定视口把右下角 4E 浮动按钮重新 open 到右下角（同 id+同 url，OBR 原地更新）。 */
async function reanchorButton(vpArg) {
  if (!buttonOpen) return false;
  var w = vpArg && vpArg.width > 0 ? vpArg.width : 0;
  var h = vpArg && vpArg.height > 0 ? vpArg.height : 0;
  if (!(w > 0 && h > 0)) {
    var vp = await infoViewport();
    w = vp.width;
    h = vp.height;
  }
  if (!(w > 0 && h > 0)) return false;
  try {
    await OBR.popover.open({
      id: ID_BUTTON,
      url: URL_BUTTON,
      width: BUTTON_SIZE,
      height: BUTTON_SIZE,
      anchorReference: "POSITION",
      anchorPosition: { left: w - RIGHT_OFFSET, top: h - BOTTOM_OFFSET },
      anchorOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" },
      transformOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" },
      hidePaper: true,
      disableClickAway: true
    });
    pageLog("info", "按钮重定位 " + w + "×" + h + " → " + (w - RIGHT_OFFSET) + "," + (h - BOTTOM_OFFSET));
    return true;
  } catch (e) {
    pageLog("err", "按钮重定位失败：" + errText(e));
    return false;
  }
}

async function registerOneTool(def) {
  try {
    await OBR.tool.create(def);
  } catch (e) {

    await OBR.tool.remove(def.id);
    await OBR.tool.create(def);
  }
}

async function registerTools() {
  if (!OBR.tool || typeof OBR.tool.create !== "function") {
    throw new Error("SDK 没有 OBR.tool.create");
  }

  await registerOneTool({
    id: TOOL_ID,
    icons: [{ icon: TOOL_ICON_URL, label: "4eNEXT to owlbear：角色卡 / 导入面板" }],
    onClick: function () {
      void openPanel("工具栏「角色卡」");
      return false;
    }
  });

  await registerOneTool({
    id: TOOL_INIT_ID,
    icons: [{ icon: TOOL_INIT_ICON_URL, label: "4eNEXT to owlbear：先攻条" }],
    onClick: function () {
      void openStripOrNotify("工具栏「先攻」");
      return false;
    }
  });
  /* v2.5.8：传送门工具（GM 拖动画圆；玩家点工具给提示，不进入绘制模式）。 */
  await registerPortalTool();
  /* v2.5.8：骰子工具按钮 → 普通可拖动窗口（替代已删除的 manifest action / launcher）。 */
  await registerOneTool({
    id: TOOL_DICE_ID,
    icons: [{ icon: TOOL_DICE_ICON_URL, label: "4eNEXT to owlbear：骰子" }],
    onClick: async function () {
      await openWinOrNotify("dice", "骰子");
      return true;
    }
  });
}

async function createContextMenu(def) {
  try {
    await OBR.contextMenu.create(def);
  } catch (e) {

    await OBR.contextMenu.remove(def.id);
    await OBR.contextMenu.create(def);
  }
}

/* v2.5：右键菜单互斥不再靠 token 上的 in-init 镜像旗标 —— 直接按 token metadata[KEY_INIT] 判断：
 *   · 在名单里   = 有 v2 元数据（宿主 filter 支持嵌套 key 路径：["metadata", KEY_INIT, "v"] === 2）；
 *   · 不在名单   = 没有 v2 条目（旧版加值缓存是数字 / {bonus,cardId}，它的 v 不是 2 → 仍显示「加入先攻」）。
 * 这样加入 / 移出 / 清理 / 别端改完名单，菜单在宿主下一次求值时自动跟着变，不需要任何镜像写入。
 * KEY_IN_INIT 只保留常量做旧存档说明，运行代码**不再读写**（旧 true/false 残留不影响判断）。 */
var KEY_IN_INIT = NS + "/in-init";

/* ---- 5. 先攻菜单互斥（按 token metadata[KEY_INIT].v === 2）+ token 删除自动清理 ---- */
function initMenuFilter(mode, gmOnly) {
  /* v2.5.8：不再按 metadata 过滤右键项 —— OBR 对「键缺失」的 filter 在不同客户端表现不一致，
   * 之前导致玩家整套先攻菜单消失。现在「加入/移出」都对所有 IMAGE token 显示，
   * 状态由 onClick 里判断并提示（已在先攻 / 不在先攻）。 */
  var filter = { every: [{ key: "type", value: "IMAGE" }], max: 1 };
  if (gmOnly !== false) filter.roles = ["GM"];
  return filter;
}

async function registerInitMenus() {
  await createContextMenu({
    id: INIT_MENU_ADD,
    icons: [{ icon: ICON_URL, label: "加入先攻", filter: initMenuFilter("out", false) }],
    onClick: function (context) { return onInitMenuClick(context, false); }
  });
  await createContextMenu({
    id: INIT_MENU_ADD_HIDDEN,
    icons: [{ icon: ICON_URL, label: "隐形加入先攻", filter: initMenuFilter("out", true) }],
    onClick: function (context) { return onInitMenuClick(context, true); }
  });
  await createContextMenu({
    id: INIT_MENU_REMOVE,
    icons: [{ icon: ICON_URL, label: "移出先攻", filter: initMenuFilter("in", false) }],
    onClick: function (context) { return onInitRemoveClick(context); }
  });
}

async function writeHpBarFlag(context, on) {
  var src = context && context.items ? context.items : [];
  var ids = [];
  for (var i = 0; i < src.length; i++) {
    var it = src[i];
    if (!it || !it.id || it.type !== "IMAGE") continue;
    ids.push(it.id);
  }
  if (!ids.length) {
    notify("没有读到可用的 IMAGE token，右键请对着一个图片 token 再试", "WARNING");
    return [];
  }
  try {
    await OBR.scene.items.updateItems(ids, function (drafts) {
      for (var j = 0; j < drafts.length; j++) {
        var d = drafts[j];
        if (!d.metadata || typeof d.metadata !== "object") d.metadata = {};
        d.metadata[KEY_HPBAR] = !!on;
      }
    });
    scheduleBars();
    stepOk("血条组件：" + (on ? "已添加 " : "已移除 ") + ids.length + " 个 token");
    return ids;
  } catch (e) {
    notify("改不了血条组件开关：" + errText(e), "ERROR");
    return [];
  }
}

async function onHpBarAdd(context) {
  var ids = await writeHpBarFlag(context, true);
  if (!ids.length) return;
  if (ids.length > 1) {

    notify("一次只能编辑一枚 token，已为第一枚打开编辑窗", "WARNING");
  }
  await openHpEdit(ids[0]);
}

async function onHpBarEdit(context) {
  var item = context && context.items && context.items[0] ? context.items[0] : null;
  if (!item || !item.id) {
    notify("没有读到要编辑的 token，右键请对着一个图片 token 再试", "WARNING");
    return;
  }
  if (item.type !== "IMAGE") {
    notify("只有图片 token 能编辑血条", "WARNING");
    return;
  }
  await openHpEdit(item.id);
}

/* v3.0（C12）：绑定相关操作共用一套权限检查 —— GM 任意，玩家只能动自己创建的 token。 */
async function bindOwnerCheck(item, verb) {
  if (!item || !item.id) return { ok: false, message: "没有读到选中的 token" };
  var role = "", pid = "";
  try { role = await OBR.player.getRole(); } catch (eRole) { role = ""; }
  if (role === "GM") return { ok: true, role: role, pid: pid, item: item };
  try { pid = await OBR.player.getId(); } catch (eId) { pid = ""; }
  var fresh = item;
  try { fresh = (await OBR.scene.items.getItems([item.id]))[0] || item; } catch (eGet) { fresh = item; }
  if (!pid || !fresh || !fresh.createdUserId || fresh.createdUserId !== pid) {
    var msg = "只能" + (verb || "操作") + "自己创建的 token；别人的 token 请让城主操作";
    notify(msg, "WARNING");
    return { ok: false, message: msg };
  }
  return { ok: true, role: role, pid: pid, item: fresh };
}

async function openBindFlow(itemId, extra) {
  var url = URL_BIND + "?item=" + encodeURIComponent(itemId);
  if (extra === "join") url += "&join=1";
  else if (extra === "unbind") url += "&unbind=1";
  try {
    await OBR.modal.open({ id: ID_BIND, url: url, width: 440, height: 600 });
    stepOk("绑定弹窗已打开");
  } catch (e) {
    stepFail("打开绑定弹窗", e);
  }
}

async function openBindMenu(context, extra) {
  var item = context && context.items && context.items[0] ? context.items[0] : null;
  var chk = await bindOwnerCheck(item, extra === "unbind" ? "解绑" : (extra === "join" ? "绑定并加入先攻" : "绑定"));
  if (!chk.ok) return;
  if (extra === "unbind") {
    var hasBind = !!(chk.item.metadata && typeof chk.item.metadata[KEY_BIND] === "string" && chk.item.metadata[KEY_BIND]);
    if (!hasBind) { notify("这枚 token 没有绑定角色卡", "WARNING"); return; }
  }
  return openBindFlow(chk.item.id, extra);
}

async function onBindHealMenu(context) {
  var item = context && context.items && context.items[0] ? context.items[0] : null;
  var chk = await bindOwnerCheck(item, "修复绑定");
  if (!chk.ok) return;
  item = chk.item;
  var cards = await getCards();
  var bound = item.metadata ? item.metadata[KEY_BIND] : "";
  if (typeof bound === "string" && bound && findCard(cards, bound)) {
    notify("这枚 token 的绑定正常，不需要修复", "WARNING");
    return;
  }
  var byName = findCardByName(cards, item.name);
  if (!byName) {
    notify("没有找到同名角色卡；请用「绑定 4E NEXT 角色卡」手动选择", "WARNING");
    return;
  }
  var ok = await healBinding(item.id, byName.id);
  if (ok) notify("已按名字修复绑定：" + (byName.name || "角色卡"), "WARNING");
  else notify("修复绑定失败：可能没有这枚 token 的修改权限", "ERROR");
}

async function registerContextMenu() {
  if (!OBR.contextMenu || typeof OBR.contextMenu.create !== "function") {
    throw new Error("SDK 没有 OBR.contextMenu.create");
  }

  await createContextMenu({
    id: NS + "/bind-menu",
    icons: [{
      icon: ICON_URL,
      label: "绑定 4E NEXT 角色卡",
      filter: {
        every: [{ key: "type", value: "IMAGE" }],
        max: 1
      }
    }],
    onClick: async function (context) { return openBindMenu(context, ""); }
  });

  /* v3.0（C12）：绑定并加入先攻 / 修复失效绑定 / 解除绑定。 */
  await createContextMenu({
    id: NS + "/bind-join-menu",
    icons: [{
      icon: ICON_URL,
      label: "绑定并加入先攻",
      filter: { every: [{ key: "type", value: "IMAGE" }], max: 1 }
    }],
    onClick: async function (context) { return openBindMenu(context, "join"); }
  });
  await createContextMenu({
    id: NS + "/bind-heal-menu",
    icons: [{
      icon: ICON_URL,
      label: "修复卡片绑定",
      filter: { every: [{ key: "type", value: "IMAGE" }], max: 1 }
    }],
    onClick: async function (context) { return onBindHealMenu(context); }
  });
  await createContextMenu({
    id: NS + "/bind-unbind-menu",
    icons: [{
      icon: ICON_URL,
      label: "解除卡片绑定",
      filter: { every: [{ key: "type", value: "IMAGE" }], max: 1 }
    }],
    onClick: async function (context) { return openBindMenu(context, "unbind"); }
  });

  await registerInitMenus();

  await createContextMenu({
    id: NS + "/hpbar-add",
    icons: [{
      icon: ICON_URL,
      label: "添加血条组件",
      filter: {
        roles: ["GM"],
        max: 1,
        every: [{ key: "type", value: "IMAGE" }],
        some: [{ key: ["metadata", KEY_HPBAR], operator: "!=", value: true }]
      }
    }],

    onClick: function (context) { return onHpBarAdd(context); }
  });
  await createContextMenu({
    id: NS + "/hpbar-remove",
    icons: [{
      icon: ICON_URL,
      label: "移除血条组件",
      filter: {
        roles: ["GM"],
        max: 1,
        every: [{ key: "type", value: "IMAGE" }],
        some: [{ key: ["metadata", KEY_HPBAR], value: true }]
      }
    }],
    onClick: function (context) { return writeHpBarFlag(context, false); }
  });

  await createContextMenu({
    id: NS + "/hpbar-edit",
    icons: [{
      icon: ICON_URL,
      label: "编辑血条",
      filter: {
        roles: ["GM"],
        max: 1,
        every: [{ key: "type", value: "IMAGE" }],
        some: [{ key: ["metadata", KEY_HPBAR], value: true }]
      }
    }],
    onClick: function (context) { return onHpBarEdit(context); }
  });

  /* v2.5.8：速览右键入口（GM / 玩家都可；单枚 IMAGE）。 */
  await createContextMenu({
    id: NS + "/glance-menu",
    icons: [{
      icon: TOOL_GLANCE_ICON_URL,
      label: "速览",
      filter: { max: 1, every: [{ key: "type", value: "IMAGE" }] }
    }],
    onClick: function () { void openGlance("右键「速览」"); }
  });

  /* v3.0：状态挂载入口。filter 只看 type（不按 metadata 过滤，玩家端也能稳定看到）；权限在 onClick 判。 */
  await createContextMenu({
    id: NS + "/marks-menu",
    icons: [{
      icon: ICON_URL,
      label: "状态",
      filter: { every: [{ key: "type", value: "IMAGE" }] }
    }],
    onClick: function (context) { return onMarksMenuClick(context); }
  });

  /* v2.5.8：GM 右键 → 编辑传送门。filter 不能按 metadata 值相等（值对象，永远不匹配），
   * 只在 onClick 里检查 metadata[KEY_PORTAL]；正常路径还有「GM 选中单枚门自动弹编辑窗」。 */
  await createContextMenu({
    id: NS + "/portal-edit",
    icons: [{
      icon: PORTAL_ICON_URL,
      label: "编辑传送门",
      filter: {
        roles: ["GM"],
        max: 1,
        every: [{ key: "type", value: "IMAGE" }]
      }
    }],
    onClick: function (context) {
      var it = context && context.items && context.items[0] ? context.items[0] : null;
      var isPortal = !!(it && it.metadata && it.metadata[KEY_PORTAL]);
      pageLog("info", "右键编辑 role=GM 是否门=" + (isPortal ? "是" : "否"));
      if (!isPortal) { notify("这枚不是传送门", "WARNING"); return; }
      return openPortalEdit(it.id);
    }
  });
}

var infoOpen = false;
var infoItemId = null;
var infoCardId = null;

/* v1.8.9：信息窗目标租约（照 hpEditTarget / Full Suite characterCards 的 sendInfoTarget）。
 * 窗口只挂载一次：换 token 时 version+1 广播 CH_INFO_TARGET，页面收到后换 itemId/cardId 重渲染，
 * 不 reload iframe。session 内的 version 必须严格递增；页面 READY 时后台重发当前 target（防丢首条）。 */
var infoSession = "";
var infoTarget = { session: "", version: 0, itemId: null, cardId: null };
var infoMode = "compact"; /* v2.5.8：compact=点token自动弹；full=右键/工具栏速览 */
var infoAckRetries = 0;
/* v1.9.0：target 广播后的 ack 兜底 —— 700ms 没收到页面 ack 就关闭重开一次（只记日志、不弹通知）。 */
var infoAckTimer = null;
var infoAckPending = null;

function newInfoSession() {
  try {
    if (typeof crypto !== "undefined" && crypto && typeof crypto.randomUUID === "function") {
      return String(crypto.randomUUID());
    }
  } catch (e) {  }
  return "info-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

function clearInfoAckTimer() {
  if (infoAckTimer) { clearTimeout(infoAckTimer); infoAckTimer = null; }
  infoAckPending = null;
}

function publishInfoTarget(itemId, cardId, expectAck) {
  if (!infoSession) infoSession = newInfoSession();
  infoTarget = {
    session: infoSession,
    version: infoTarget.version + 1,
    itemId: typeof itemId === "string" ? itemId : (itemId || ""),
    cardId: typeof cardId === "string" ? cardId : (cardId || "")
  };
  var sent = sendHello(CH_INFO_TARGET, infoTarget);
  if (expectAck) {
    clearInfoAckTimer();
    infoAckPending = {
      session: infoSession,
      version: infoTarget.version,
      itemId: infoTarget.itemId,
      cardId: infoTarget.cardId
    };
    infoAckTimer = setTimeout(function () {
      infoAckTimer = null;
      var pend = infoAckPending;
      infoAckPending = null;
      if (!pend || !infoOpen) return;
      /* v2.5.8：最多兜底重开 2 次，避免页面加载失败时无限开关把宿主拖到卡死。 */
      if (infoAckRetries >= 2) {
        pageLog("err", "速览 target 连续 " + infoAckRetries + " 次无 ack，已停止兜底重开（页面可能加载失败）");
        return;
      }
      infoAckRetries++;
      /* 只记日志不弹通知：极端情况下页面没刷新，主动关掉重开一次保证内容换过去。 */
      pageLog("err", "速览 target v=" + pend.version + " 700ms 无 ack → 兜底关闭重开一次");
      void (async function () {
        try {
          await closeInfo();
          await new Promise(function (r) { setTimeout(r, 80); });
          await openInfo(pend.itemId, pend.cardId, pend.mode);
        } catch (e) {
          stepFail("兜底重开速览窗", e);
        }
      })();
    }, 700);
  }
  return sent;
}

function resetInfoTarget() {
  clearInfoAckTimer();
  infoSession = "";
  infoTarget = { session: "", version: 0, itemId: null, cardId: null };
}

var infoReadyTimer = null;
function clearInfoReadyWatchdog() {
  if (infoReadyTimer) { clearTimeout(infoReadyTimer); infoReadyTimer = null; }
}
function armInfoReadyWatchdog() {
  clearInfoReadyWatchdog();
  infoReadyTimer = setTimeout(function () {
    infoReadyTimer = null;
    if (!infoOpen) return;
    /* v2.5.8：不再 5 秒超时就关窗（GitHub Pages 偶发连接重置时，模块晚到几秒很常见，
     * 关窗反而更烦）。只提示一次并保留窗口，页面自己会在加载完成后正常渲染。 */
    pageLog("warn", "速览页 15s 未 ready（网络慢 / 模块未加载完），保留窗口等待");
    try { notify("速览页加载较慢（网络问题，仍在加载）：可稍等或关闭重开", "WARNING"); } catch (eN) { /* 忽略 */ }
  }, 15000);
}
function onInfoReady(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  var session = data && typeof data.session === "string" ? data.session : "";
  if (session && infoSession && session !== infoSession) return;
  if (!infoSession) return;
  clearInfoReadyWatchdog();
  /* 页面刚挂载 / 拖动重开后会发 READY：重发当前 target（第一条广播可能在 iframe 加载前丢了）。 */
  void sendHello(CH_INFO_TARGET, infoTarget);
}

function onInfoAck(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  if (!data || typeof data !== "object") return;
  var session = typeof data.session === "string" ? data.session : "";
  if (!session || session !== infoSession) return;
  var version = typeof data.version === "number" ? data.version : 0;
  if (infoAckPending && version >= infoAckPending.version) clearInfoAckTimer();
}

var infoGeom = null;

var infoDrag = null;
var infoDragTimer = null;
var dragWanted = null;
var dragBusy = false;

async function getCards() {
  var box = null;
  try {
    var meta = await OBR.room.getMetadata();
    box = meta[KEY_CARDS];
  } catch (e) {
    pageLog("err", "读取房间数据失败：" + errText(e));
  }

  /* v1.8.0：房间名单（精简副本）与场景 item（完整数据）是同一批卡的两层副本，按 id 取并集，
   * 同 id 优先用场景里的完整卡。只认房间列表会漏掉「房间名单过期但新卡写进场景」的卡（F1）。 */
  var roomCards = box && Array.isArray(box.cards) ? box.cards : [];
  var scene = await sceneCardsFallback();
  var byId = {};
  var i;
  for (i = 0; i < scene.length; i++) {
    if (scene[i] && scene[i].id) byId[scene[i].id] = scene[i];
  }
  var out = [];
  var seen = {};
  for (i = 0; i < roomCards.length; i++) {
    var w = roomCards[i];
    if (!w || typeof w.id !== "string" || !w.id || seen[w.id]) continue;
    seen[w.id] = 1;
    out.push(byId[w.id] || w);
  }
  for (i = 0; i < scene.length; i++) {
    var sc = scene[i];
    if (!sc || typeof sc.id !== "string" || !sc.id || seen[sc.id]) continue;
    seen[sc.id] = 1;
    out.push(sc);
  }
  if (out.length) return out;

  var local = localCardsFallback();
  if (local) return local.cards;
  return [];
}

/** 当前场景里挂在隐藏 item 上的卡片（精简格式，只用得上 id / name），没有就 []。 */
async function sceneCardsFallback() {
  try {
    var items = await OBR.scene.items.getItems(function (i) {
      return !!(i && i.metadata && i.metadata[KEY_CARD_ITEM]);
    });
    var out = [];
    if (!items || !items.length) return out;
    for (var i = 0; i < items.length; i++) {
      var box = items[i].metadata[KEY_CARD_ITEM];
      var wire = box && box.card;
      if (!wire || typeof wire !== "object") continue;
      if (typeof wire.id !== "string" || !wire.id) continue;
      out.push(wire);
    }
    out.sort(function (a, b) { return (a.importedAt || 0) - (b.importedAt || 0); });
    return out;
  } catch (e) {
    return [];
  }
}

function findCard(cards, id) {
  if (!id) return null;
  for (var i = 0; i < cards.length; i++) if (cards[i].id === id) return cards[i];
  return null;
}

async function anchorOf(itemId) {
  try {
    var bounds = await OBR.scene.items.getItemBounds([itemId]);
    var scale = await OBR.viewport.getScale();
    var p = await OBR.viewport.transformPoint(bounds.center);
    return { left: p.x, top: p.y - (bounds.height * scale) / 2 };
  } catch (e) {
    return null;
  }
}

/* v2.5.8：最近一次成功读到的视口尺寸（轮询 / infoViewport 都更新），供拖动 start / clamp 参考。 */
var lastVp = { width: 0, height: 0 };
async function infoViewport() {
  var vp = { width: 0, height: 0 };
  try { vp.width = await OBR.viewport.getWidth(); } catch (e) { vp.width = 0; }
  try { vp.height = await OBR.viewport.getHeight(); } catch (e) { vp.height = 0; }
  if (vp.width > 0 && vp.height > 0) {
    lastVp = { width: vp.width, height: vp.height };
  } else if (lastVp && lastVp.width > 0 && lastVp.height > 0) {
    vp = { width: lastVp.width, height: lastVp.height };
    pageLog("info", "viewport 读数为 0，使用上次视口 " + vp.width + "x" + vp.height);
  } else {
    vp = { width: 1280, height: 720 };
    pageLog("info", "viewport 读数为 0，使用兜底视口 1280x720");
  }
  return vp;
}
