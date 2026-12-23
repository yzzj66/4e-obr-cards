/* 4eNEXT to owlbear · background 分段：启动 / 调试钩子（由 dev/build-background.mjs 按文件名顺序拼接；不要直接加载本段） */
/* ---- 10. 启动：工具栏 ×4 / 右键 / 浮动按钮 / 各频道订阅 ---- */
/* v3.1 性能：每个弹窗已打包为一个 ESM（assets/bundles/*.js）；后台启动时并行预热最常用的
 * info（角色卡速览）与 hp-edit（血条窗），之后再预热其它弹窗。全用 ?v=PLUGIN_VERSION，
 * 不 await、失败静默，不阻塞工具栏 / 右键注册。 */
var WARM_CORE = ["assets/bundles/info.js", "assets/bundles/hp-edit-page.js", "data/card-index.js"];
var WARM_REST = [
  "assets/bundles/panel.js", "assets/bundles/marks-picker-page.js", "assets/bundles/bind.js",
  "assets/bundles/settings-page.js", "assets/bundles/initiative-page.js", "assets/bundles/dice-page.js",
  "assets/bundles/dice-history-page.js", "assets/bundles/effect-page.js", "assets/bundles/button.js"
];
function warmPageBundles(rels) {
  try {
    var v = "?v=" + encodeURIComponent(PLUGIN_VERSION);
    for (var i = 0; i < rels.length; i++) {
      var u = pageUrl(rels[i]) + v;
      try {
        var p = fetch(u, { cache: "force-cache" });
        if (p && typeof p.catch === "function") p.catch(function () { /* 预热失败静默 */ });
      } catch (e) { /* 忽略 */ }
    }
  } catch (e2) { /* 忽略 */ }
}
async function boot() {
  if (booted) return;
  booted = true;
  var t0 = Date.now();

  pageLog("info", "OBR.onReady 触发；插件 v" + PLUGIN_VERSION + "；BASE=" + BASE);
  try { roomAuditLog(await OBR.room.getMetadata(), {}); } catch (eAudit) { /* 忽略 */ }
  pageLog("info", "OBR.isAvailable=" + String(OBR.isAvailable) + "；isReady=" + String(OBR.isReady));
  try { warmPageBundles(WARM_CORE); } catch (eWarm) { /* 忽略 */ }

  bootStatus.tool = await attempt("注册工具栏按钮 (OBR.tool.create ×4)", registerTools);

  bootStatus.menu = await attempt("注册右键菜单 (OBR.contextMenu.create)", registerContextMenu);

  bootStatus.scene = await sceneReady();
  bootStatus.button = await syncSceneButton();
  if (bootStatus.button) stepOk("打开右下角浮动按钮 ✓");
  else if (!bootStatus.scene) stepOk("场景还没就绪，浮动按钮等进入地图后再开");

  markStripClosed(false);
  markDiceHistClosed(false);
  markDiceClosed(false);
  await refreshInitKnownTokens();

  /* v2.5：GM 启动时把旧「房间/场景整份先攻名单」迁到 token metadata + 场景 combat（只做一次）。 */
  await attempt("迁移旧先攻名单到 token metadata（GM）", migrateInitiativeFromLegacy);
  if (bootStatus.scene) scheduleMarksSync();
  /* v1.9.2：延迟 800ms 自动开骰子记录窗口（别和 1.5s 的静态资源预热抢）。 */
  setTimeout(function () { void maybeAutoOpenDiceHistory(); }, 800);
  setTimeout(function () { void maybeAutoOpenDice(); }, 900);

  await attempt("订阅 scene.onReadyChange", function () {
    OBR.scene.onReadyChange(function (ready) {
      void syncSceneButton();
      scheduleBars();

      void refreshInitKnownTokens();
      if (ready !== false) {
        void migrateInitiativeFromLegacy();
        scheduleMarksSync();
        void maybeAutoOpenStrip("进入房间自动显示先攻条");
        setTimeout(function () { void maybeAutoOpenDiceHistory(); }, 800);
        setTimeout(function () { void maybeAutoOpenDice("进入房间自动打开骰子（换场景）"); }, 900);
      }
    });
  });
  await attempt("订阅 player.onChange", function () {
    OBR.player.onChange(scheduleRefresh);
  });
  await attempt("订阅 scene.items.onChange", function () {
    OBR.scene.items.onChange(function () {
      scheduleRefresh();
      scheduleBars();

      scheduleInitPrune();
      /* v3.1.4：token 被拖动 / 改大小时 getItemBounds 会变；重排状态标（layoutSig 保证自己写回不会死循环）。 */
      scheduleMarksSync();
    });
  });
  await attempt("订阅 scene.grid.onChange（血条尺寸）", function () {
    if (!OBR.scene.grid || typeof OBR.scene.grid.onChange !== "function") return;
    OBR.scene.grid.onChange(function () {
      cachedDpi = 0;
      scheduleBars();
      scheduleMarksSync(); /* v3.1.3：状态标大小跟 gridDpi / token 格数走，grid 改了也重排 */
    });
  });
  await attempt("订阅 room.onMetadataChange", function () {
    OBR.room.onMetadataChange(function (meta) {
      void meta;
      scheduleRefresh();
      /* v3.0：状态配置可能被 GM 保存（marks.html）→ 重排已挂的标签。 */
      scheduleMarksSync();
    });
  });
  await attempt("订阅 scene.onMetadataChange（场景兜底存储）", function () {
    if (!OBR.scene || typeof OBR.scene.onMetadataChange !== "function") return;
    OBR.scene.onMetadataChange(function (meta) {
      void meta;
      scheduleRefresh();
      scheduleBars();
      scheduleMarksSync();
    });
  });
  await attempt("订阅 " + CH_INFO_SIZE + "（速览窗自动高度）", function () {
    OBR.broadcast.onMessage(CH_INFO_SIZE, onInfoSize);
  });
  await attempt("订阅 " + CH_INFO_DRAG + "（速览弹窗拖动）", function () {
    OBR.broadcast.onMessage(CH_INFO_DRAG, onInfoDrag);
  });
  await attempt("订阅 " + CH_DICE_ROLL + "（所有客户端后台直接开全屏动画）", function () {
    OBR.broadcast.onMessage(CH_DICE_ROLL, async function (ev) {
      var d = ev && ev.data ? ev.data : null;
      var reason = diceRollRejectReason(d);
      if (!reason && !diceRollValid(d)) reason = "invalid";
      if (reason) {
        pageLog("info", "dice roll rejected reason=" + reason);
        if (await isLocalRollSender(ev, d)) notify(reason === "too-many" ? DICE_MSG_TOO_MANY : reason === "too-big" ? DICE_MSG_TOO_BIG : "本次投掷内容无效，已忽略", "WARNING");
        return;
      }
      var client = String((ev && (ev.connectionId || ev.playerId)) || d.rollerId || "?");
      var now = Date.now();
      if (diceRollLastBy[client] && now - diceRollLastBy[client] < DICE_ROLL_MIN_MS) {
        pageLog("info", "dice roll throttled client=" + client);
        if (await isLocalRollSender(ev, d)) notify(DICE_MSG_TOO_FAST, "WARNING");
        return;
      }
      diceRollLastBy[client] = now;
      void openDiceFx(d);
    });
  });
  await attempt("订阅 " + CH_DICE_CLEAR + "（清场关闭动画）", function () {
    OBR.broadcast.onMessage(CH_DICE_CLEAR, function (ev) {
      var d = ev && ev.data ? ev.data : {};
      closeDiceFx(d);
      pageLog("info", "dice fx clear roll=" + (d.rollId || "all"));
    });
  });
  await attempt("订阅 " + CH_INIT_JOIN + "（玩家请求加入先攻）", function () {
    OBR.broadcast.onMessage(CH_INIT_JOIN, onInitJoinRequest);
  });
  await attempt("订阅 " + CH_INIT_JOIN_ACK + "（加入先攻结果）", function () {
    OBR.broadcast.onMessage(CH_INIT_JOIN_ACK, onInitJoinAck);
  });
  await attempt("订阅 " + CH_INIT_REQUEST + "（玩家结束回合）", function () {
    OBR.broadcast.onMessage(CH_INIT_REQUEST, onInitRequest);
  });
  await attempt("订阅 " + CH_WIN_DRAG + "（独立窗口拖动）", function () {
    OBR.broadcast.onMessage(CH_WIN_DRAG, onWinDrag);
  });
  await attempt("订阅 " + CH_STRIP_DRAG + "（先攻条拖动）", function () {
    OBR.broadcast.onMessage(CH_STRIP_DRAG, onStripDrag);
  });
  await attempt("订阅 " + CH_STRIP_CMD + "（先攻条命令：列表 / 尺寸）", function () {
    OBR.broadcast.onMessage(CH_STRIP_CMD, onStripCmd);
  });

  await attempt("订阅 " + CH_WIN_RESIZE + "（窗口调整大小）", function () {
    OBR.broadcast.onMessage(CH_WIN_RESIZE, onWinResize);
  });
  await attempt("订阅 " + CH_WIN_CLOSE + "（窗口 ✕ 兜底）", function () {
    OBR.broadcast.onMessage(CH_WIN_CLOSE, onWinClose);
  });
  /* v1.8.2：先攻条点卡片头像时，页面先发这条 → 后台 1.5s 内不自动弹速览（token 仍会选中高亮）。 */
  await attempt("订阅 " + CH_GLANCE_SUPPRESS + "（先攻条点卡片：暂不弹速览）", function () {
    OBR.broadcast.onMessage(CH_GLANCE_SUPPRESS, function () {
      suppressGlanceUntil = Date.now() + 1500;
    });
  });
  /* v1.9.2：骰子历史不再落房间数据；GM 启动时把旧 KEY_ROLLS 迁移到本机并清空房间残留。 */
  await attempt("迁移房间旧骰子历史到本机（GM）", function () {
    return migrateRollsFromRoom();
  });
  await attempt("订阅 " + CH_ROLL_CLEAR + "（清空骰子记录）", function () {
    OBR.broadcast.onMessage(CH_ROLL_CLEAR, onRollClear);
  });
  await attempt("订阅 " + CH_DICE_HIST_CMD + "（记录窗口开关）", function () {
    OBR.broadcast.onMessage(CH_DICE_HIST_CMD, onDiceHistCmd);
  });
  await attempt("订阅 " + CH_HP_EDIT_READY + "（血条编辑窗握手）", function () {
    OBR.broadcast.onMessage(CH_HP_EDIT_READY, onHpEditReady);
  });
  await attempt("订阅 " + CH_HP_EDIT_SAVED + "（血条编辑窗保存）", function () {
    OBR.broadcast.onMessage(CH_HP_EDIT_SAVED, onHpEditSaved);
  });
  await attempt("订阅 " + CH_HPEDIT_LOG + "（血条编辑窗日志）", function () {
    OBR.broadcast.onMessage(CH_HPEDIT_LOG, function (ev) {
      var d = ev && ev.data !== undefined ? ev.data : ev;
      if (!d || typeof d.msg !== "string") return;
      try { console.log("[4enext][hpEdit] " + d.msg); } catch (e) { /* 忽略 */ }
    });
  });
  await attempt("订阅 " + CH_HP_REPAINT + "（血条编辑窗重绘）", function () {
    OBR.broadcast.onMessage(CH_HP_REPAINT, onHpRepaint);
  });
  await attempt("订阅 " + CH_HP_EDIT_ACK + "（血条编辑窗切换 ack）", function () {
    OBR.broadcast.onMessage(CH_HP_EDIT_ACK, onHpEditAck);
  });
  /* v1.8.9：信息窗页面 ready → 重发当前 target（防第一条 target 在 iframe 加载前丢掉）。 */
  await attempt("订阅 " + CH_INFO_READY + "（速览页 ready 握手）", function () {
    OBR.broadcast.onMessage(CH_INFO_READY, onInfoReady);
  });
  /* v1.9.0：页面刷新成功的 ack（同一 session + version ≥ pending 才清兜底计时器）。 */
  await attempt("订阅 " + CH_INFO_ACK + "（速览页刷新 ack）", function () {
    OBR.broadcast.onMessage(CH_INFO_ACK, onInfoAck);
  });
  /* v2.5.8：OBR SDK 没有 viewport.onChange → 安装 500ms 轮询重锚。
   * 视口变化时：按钮重新 open 到右下角（同 id+url），各窗口 / 先攻条用新 vp reclamp。 */
  await attempt("重建传送门 ghost（启动）", async function () {
    try {
      if (await sceneReady()) {
        var allGhost = await OBR.scene.items.getItems();
        await portalGhostSync(allGhost);
      }
    } catch (eGhostBoot) { /* 场景没准备好就等 onChange 重建 */ }
    return true;
  });
  await attempt("清理旧传送门窗口残留（boot）", function () {
    try { void OBR.popover.close(ID_PORTAL_DEST); } catch (e1) {  }
    try { void OBR.popover.close(ID_PORTAL_EDIT); } catch (e2) {  }
    try { void OBR.popover.close(portalOldDestId); } catch (e3) {  }
    pageLog("info", "portal dest 清理残留");
    return true;
  });
  await attempt("安装视口轮询重锚（500ms）", function () {
    addViewportAnchorListener(function (vp) {
      return (async function () {
        await reanchorButton(vp);
        await reclampWins(vp);
        await reclampStrip(vp);
      })();
    });
    return true;
  });

  /* v2.5.8：传送门频道 + 拖动进门侦测。 */
  await attempt("订阅 " + CH_OPEN_SETTINGS + "（浮动按钮 → 设置）", function () {
    OBR.broadcast.onMessage(CH_OPEN_SETTINGS, function () { void openWinOrNotify("settings", "右下角设置按钮"); });
  });
  await attempt("订阅 " + CH_MARKS_CHANGED + "（状态配置变更 → 重排）", function () {
    OBR.broadcast.onMessage(CH_MARKS_CHANGED, function () { scheduleMarksSync(); });
  });
  await attempt("订阅 " + CH_DIAG_GET + "（一键诊断）", function () {
    OBR.broadcast.onMessage(CH_DIAG_GET, onDiagGet);
  });
  await attempt("订阅 " + CH_ROOM_CLEANED + "（旧房间数据已清理）", function () {
    OBR.broadcast.onMessage(CH_ROOM_CLEANED, function (ev) {
      var d = ev && ev.data !== undefined ? ev.data : ev;
      pageLog("info", "房间旧版残留已清理：" + JSON.stringify(d && d.cleared ? d.cleared : []));
      scheduleRefresh();
      scheduleBars();
    });
  });
  await attempt("订阅 " + CH_PORTAL_SAVE + "（传送门编辑保存）", function () {
    OBR.broadcast.onMessage(CH_PORTAL_SAVE, onPortalSave);
  });
  await attempt("订阅 " + CH_PORTAL_TELEPORT + "（传送门传送）", function () {
    OBR.broadcast.onMessage(CH_PORTAL_TELEPORT, onPortalTeleport);
  });
  await attempt("订阅 scene.items.onChange（传送门拖动侦测）", function () {
    OBR.scene.items.onChange(function () { void onPortalItemsChange(); });
  });
  await attempt("清理传送门预览残留（启动）", function () {
    void portalClearPreviewResidue("boot");
    return true;
  });
  await attempt("订阅 player.onChange（GM 选中传送门自动编辑）", function () {
    OBR.player.onChange(function () { void syncPortalEditFromSelection(); });
  });
  await attempt("订阅 " + CH_PORTAL_EDIT_CLOSE + "（编辑窗用户关闭）", function () {
    OBR.broadcast.onMessage(CH_PORTAL_EDIT_CLOSE, onPortalEditClosed);
  });

  void maybeAutoOpenStrip();

  await refreshInfo().catch(function (e) { stepFail("初始化速览", e); });

  await watchLocalBars();
  scheduleBars();

  /* v3.1：启动 700ms 后再并行预热其它已打包弹窗（旧版是 1.5s 后串行拉 11 个未打包模块）。 */
  setTimeout(function () { warmPageBundles(WARM_REST); }, 700);

  var mark = function (v) { return v ? "✓" : "✗"; };
  var okLine = "4eNEXT to owlbear v" + PLUGIN_VERSION + " 已加载：工具栏×4 " + mark(bootStatus.tool) +
    " · 右键" + mark(bootStatus.menu) +
    " · 浮动按钮" + (bootStatus.scene ? mark(bootStatus.button) : "（等进地图）");
  var allOk = bootStatus.tool && bootStatus.menu;
  pageLog(allOk ? "ok" : "err", okLine + "；耗时 " + (Date.now() - t0) + "ms");

  if (diagNotifyEnabled() && !allOk) notify(okLine, "WARNING");

  await sendHello(CH_HELLO, { version: PLUGIN_VERSION, status: bootStatus, at: Date.now(), href: location.href });
  try {
    OBR.broadcast.onMessage(CH_PING, function () {
      void sendHello(CH_PONG, { version: PLUGIN_VERSION, status: bootStatus, at: Date.now(), href: location.href });
    });
  } catch (e) {
    pageLog("err", "订阅 " + CH_PING + " 失败：" + errText(e));
  }
}

try {
  window.addEventListener("error", function (ev) {
    var msg = ev && ev.message ? ev.message : "脚本错误";
    pageLog("err", "未捕获错误：" + msg);
    if (booted) notify("4E插件出错（脚本异常）：" + msg, "ERROR");
  });
  window.addEventListener("unhandledrejection", function (ev) {
    var msg = errText(ev && ev.reason);
    pageLog("err", "未处理的 Promise 拒绝：" + msg);
    if (booted) notify("4E插件出错（异步异常）：" + msg, "ERROR");
  });
} catch (e) {  }

if (typeof OBR === "undefined" || !OBR || typeof OBR.onReady !== "function") {

  pageLog("err", "没有拿到 OBR 对象：vendor/obr-sdk.js 没拼进 bundle，或 SDK 加载失败");
  try {
    var stEl = document.getElementById("diag-state");
    if (stEl) { stEl.className = "bad"; stEl.textContent = "没有拿到 OBR 对象：右键菜单 / 先攻都不会工作"; }
  } catch (e2) {  }
  if (diagNotifyEnabled()) notify("4E 后台：没有拿到 OBR 对象，右键菜单 / 先攻都不会工作", "ERROR");
} else {

  try {
    OBR.onReady(boot);
  } catch (e3) {
    pageLog("err", "注册 OBR.onReady 失败：" + errText(e3));
    if (diagNotifyEnabled()) notify("4E 后台：注册 OBR.onReady 失败：" + errText(e3), "ERROR");
  }
}

/* ---- 只读调试钩子（v1.8.0）：
 * 暴露血条几何的纯函数与常数，供 dev/test-geometry.mjs 在 Node 里对**真实源码**做离线断言。
 * 只读：页面运行时没有任何代码会写这个对象；挂在 window 上也只是多一个引用。 */
if (typeof window !== "undefined") {
  window.__4eBar = {
    version: PLUGIN_VERSION,
    barLayout: barLayout,
    barSig: barSig,
    barRolesKey: barRolesKey,
    roundedRectPoints: roundedRectPoints,
    shieldPoints: shieldPoints,
    circlePoints: circlePoints,
    quantiseRatio: quantiseRatio,
    CONSTANTS: {
      SHIELD_DIAMETER: SHIELD_DIAMETER,
      DEF_CIRCLE_DIAMETER: DEF_CIRCLE_DIAMETER,
      DEF_CIRCLE_SEGMENTS: DEF_CIRCLE_SEGMENTS,
      SHIELD_INSET: SHIELD_INSET,
      DEF_GAP: DEF_GAP,
      HP_RING_THICK: HP_RING_THICK,
      HP_RING_INSET: HP_RING_INSET,
      HP_RING_SEGMENTS: HP_RING_SEGMENTS,
      HP_RING_BG_OPACITY: HP_RING_BG_OPACITY,
      COLOR_HP_FILL: COLOR_HP_FILL,
      COLOR_HP_BLOODIED: COLOR_HP_BLOODIED,
      COLOR_RING_BG: COLOR_RING_BG,
      DEF_CORNER: DEF_CORNER,
      DEF_COLORS: DEF_COLORS,
      DEF_ROW: DEF_ROW,
      DEF_DROP: DEF_DROP,
      BAR_Z: BAR_Z
    }
  };
  window.__4ePortal = {
    version: PLUGIN_VERSION,
    portalMeta: portalMeta,
    portalDestinations: portalDestinations,
    portalHexSpiral: portalHexSpiral,
    portalPlanTeleport: portalPlanTeleport,
    portalWallSegments: portalWallSegments,
    portalPointSafe: portalPointSafe,
    portalPathSafe: portalPathSafe,
    portalSegIntersect: portalSegIntersect,
    portalTokenRadius: portalTokenRadius,
    portalSuppressed: portalSuppressed,
    onPortalTeleport: onPortalTeleport,
    syncPortalEditFromSelection: syncPortalEditFromSelection,
    withWindowVersion: withWindowVersion,
    onPortalEditClosed: onPortalEditClosed,
    portalClearPreviewResidue: portalClearPreviewResidue,
    portalLifecycleSync: portalLifecycleSync,
    portalDragBegin: portalDragBegin,
    portalDragFinish: portalDragFinish,
    portalScaleFor: portalScaleFor,
    portalImageItem: portalImageItem,
    portalGhostSync: portalGhostSync,
    portalPairCreate: portalPairCreate,
    moveTokensWithFogBypass: moveTokensWithFogBypass,
    portalFogMetaKey: portalFogMetaKey,
    portalRadiusFromScale: portalRadiusFromScale,
    portalScaleRadiusSync: portalScaleRadiusSync,
    portalDetectDragEnd: portalDetectDragEnd,
    openDestinationPopover: openDestinationPopover,
    portalTeleportLanded: function () { return portalTeleportLanded; },
    onPortalSave: onPortalSave,
    portalSceneDpi: portalSceneDpi,
    registerPortalTool: registerPortalTool,
    CONSTANTS: {
      KEY_PORTAL: KEY_PORTAL,
      PORTAL_MIN_RADIUS: PORTAL_MIN_RADIUS,
      PORTAL_WALL_PADDING: PORTAL_WALL_PADDING,
      PORTAL_SUPPRESS_MS: PORTAL_SUPPRESS_MS,
      TOOL_PORTAL_ID: TOOL_PORTAL_ID,
      TOOL_PORTAL_MODE_ID: TOOL_PORTAL_MODE_ID,
      TOOL_PORTAL_PAIR_MODE_ID: TOOL_PORTAL_PAIR_MODE_ID,
      PORTAL_PREVIEW_TAG: PORTAL_PREVIEW_TAG
    }
  };
  /* v3.0 调试 / 测试钩子（只读）：状态挂载 + 诊断快照；不会自动执行写盘。 */
  window.__4eMarks = {
    version: PLUGIN_VERSION,
    scheduleMarksSync: scheduleMarksSync,
    syncMarksScene: syncMarksScene,
    openMarksPickerFromContext: onMarksMenuClick,
    readMarksConfigSafe: readMarksConfigSafe,
    loadMarksCore: loadMarksCore
  };
  window.__4eDiag = {
    version: PLUGIN_VERSION,
    snapshot: buildDiagSnapshot,
    logs: function () { return LOG_RING.slice(); },
    pageLog: pageLog
  };
}
