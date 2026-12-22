/* 4eNEXT to owlbear · background 分段：速览数据 / 选中联动（由 dev/build-background.mjs 按文件名顺序拼接；不要直接加载本段） */
/* ---- 6. 速览弹窗 /info：尺寸 / 位置记忆 / 拖动 ---- */
function infoSize(vp, mode) {
  var wantW = mode === "full" ? INFO_W_FULL : INFO_W_COMPACT;
  /* v2.5.8：初始高度只给骨架大小（compact 200 / full 420），页面渲染后自己 setHeight 长高；
   * 以前一上来 700，页面若加载慢/失败就是一大片「加载中…」空窗。 */
  var initH = mode === "full" ? 420 : 200;
  var availH = (vp.height || 760) - 40;
  return {
    width: Math.max(INFO_MIN_W, Math.min(wantW, (vp.width || wantW + 40) - 32)),
    height: Math.max(160, Math.min(initH, availH, INFO_H))
  };
}

function clampInfoPos(left, top, size, vp) {
  var m = INFO_VIEW_MARGIN;
  var out = { left: Math.round(left), top: Math.round(top) };
  if (vp && vp.width > 0) out.left = Math.round(Math.min(Math.max(out.left, m), Math.max(m, vp.width - size.width - m)));
  if (vp && vp.height > 0) out.top = Math.round(Math.min(Math.max(out.top, m), Math.max(m, vp.height - size.height - m)));
  return out;
}

function readInfoPosMap() {
  try {
    var raw = localStorage.getItem(INFO_POS_KEY);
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

function readInfoPos(itemId) {
  if (!itemId) return null;
  return readInfoPosMap()[itemId] || null;
}

function writeInfoPos(itemId, pos) {
  if (!itemId || !pos) return;
  try {
    var map = readInfoPosMap();
    delete map[itemId];
    map[itemId] = { left: Math.round(pos.left), top: Math.round(pos.top) };
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length - INFO_POS_MAX; i++) delete map[keys[i]];
    safeLocalSet(INFO_POS_KEY, JSON.stringify({ v: 1, pos: map }));
  } catch (e) {  }
}

function clearInfoPos(itemId) {
  if (!itemId) return;
  try {
    var map = readInfoPosMap();
    delete map[itemId];
    if (!Object.keys(map).length) localStorage.removeItem(INFO_POS_KEY);
    else safeLocalSet(INFO_POS_KEY, JSON.stringify({ v: 1, pos: map }));
  } catch (e) {  }
}

function infoPopoverOptions(pos, size, url) {
  return {
    id: ID_INFO,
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

async function showInfoAt(pos, size, url, itemId, cardId, vp) {
  armInfoReadyWatchdog();
  await OBR.popover.open(infoPopoverOptions(pos, size, url));
  infoOpen = true;
  infoItemId = itemId;
  infoCardId = cardId;
  infoGeom = {
    left: pos.left,
    top: pos.top,
    width: size.width,
    height: size.height,
    url: url,
    vp: { width: vp.width, height: vp.height }
  };
}

async function infoAutoPos(itemId, size, vp) {
  var saved = readInfoPos(itemId);
  if (saved) return clampInfoPos(saved.left, saved.top, size, vp);
  var anchor = await anchorOf(itemId);
  if (anchor) {
    return clampInfoPos(anchor.left - size.width / 2, anchor.top - INFO_TOKEN_GAP - size.height, size, vp);
  }

  return clampInfoPos((vp.width || 0) / 2 - size.width / 2, INFO_VIEW_MARGIN, size, vp);
}

var INFO_MODE_AUTO = "compact";
/* v2.5.8：页面自动收高后同步给后台，拖动/重开用真实高度，否则会弹回 700 空窗。 */
function onInfoSize(ev) {
  var d = ev && ev.data !== undefined ? ev.data : ev;
  if (!d || !infoGeom) return;
  var h = Math.round(Number(d.height));
  if (isFinite(h) && h >= 200 && h <= 760) infoGeom.height = h;
  var w = Math.round(Number(d.width));
  if (isFinite(w) && w >= INFO_MIN_W && w <= 700) infoGeom.width = w;
}

async function openInfo(itemId, cardId, mode) {
  var wantMode = mode === "full" ? "full" : INFO_MODE_AUTO;
  /* v2.5.8 bugfix：复用单窗时必须确认**模式一致**。旧代码直接复用紧凑窗当完整窗用，
   * 右键「速览」会把完整界面挤进 400px；反过来完整窗开着时点 token 也不会回到紧凑。 */
  if (infoOpen && infoMode !== wantMode) {
    await closeInfo();
    await new Promise(function (r) { setTimeout(r, 80); });
  }
  infoMode = wantMode;
  /* v1.8.9：**单窗挂载** —— 窗口已经开着同一枚 token 换 target 即可，绝不重开 iframe
   * （每次都新建 iframe 要重新下载 / 解析 ~430KB 脚本，是「切换 token 黑屏」的根因）。 */
  if (infoOpen) {
    infoItemId = itemId;
    infoCardId = cardId;
    /* 复用路径要 ack 兜底：700ms 内页面没刷新（无 ack）就关闭重开一次。 */
    await publishInfoTarget(itemId, cardId, true);
    return;
  }
  var vp = await infoViewport();
  var size = infoSize(vp, infoMode);
  var pos = await infoAutoPos(itemId, size, vp);
  if (!infoSession) infoSession = newInfoSession();

  var url = URL_INFO + "?v=" + encodeURIComponent(PLUGIN_VERSION) +
    "&item=" + encodeURIComponent(itemId) + "&card=" + encodeURIComponent(cardId) +
    "&session=" + encodeURIComponent(infoSession) +
    "&mode=" + encodeURIComponent(infoMode);
  infoAckRetries = 0;
  await showInfoAt(pos, size, url, itemId, cardId, vp);
  /* 首次挂载后广播 target：页面若在 iframe 加载完成前就 READY，onInfoReady 会补发。 */
  await publishInfoTarget(itemId, cardId);
}

async function closeInfo() {
  clearInfoReadyWatchdog();
  if (infoDragTimer) { clearTimeout(infoDragTimer); infoDragTimer = null; }
  infoDrag = null;
  infoGeom = null;
  if (!infoOpen) return;
  try { await OBR.popover.close(ID_INFO); } catch (e) {  }
  infoOpen = false;
  infoItemId = null;
  infoCardId = null;
  resetInfoTarget();
}

function queueInfoDrag(pos) {
  if (!infoGeom) return;
  dragWanted = {
    pos: { left: pos.left, top: pos.top },
    size: { width: infoGeom.width, height: infoGeom.height },
    url: infoGeom.url
  };
  void pumpInfoDrag();
}

async function pumpInfoDrag() {
  if (dragBusy) return;
  dragBusy = true;
  try {
    while (dragWanted) {
      var job = dragWanted;
      dragWanted = null;
      try {
        await OBR.popover.open(infoPopoverOptions(job.pos, job.size, job.url));
        if (infoGeom) {
          infoGeom.left = job.pos.left;
          infoGeom.top = job.pos.top;
        }
      } catch (e) {
        pageLog("err", "拖动速览弹窗失败：" + errText(e));
        break;
      }
    }
  } finally {
    dragBusy = false;

    if (dragWanted) void pumpInfoDrag();
  }
}

function touchInfoDragTimer() {
  if (infoDragTimer) clearTimeout(infoDragTimer);
  infoDragTimer = setTimeout(function () {
    infoDragTimer = null;
    if (!infoDrag) return;
    if (infoDrag.moved && infoGeom) writeInfoPos(infoDrag.itemId, infoGeom);
    infoDrag = null;
    pageLog("info", "速览弹窗拖动超时，已按最后位置收尾");
  }, INFO_DRAG_IDLE_MS);
}

function onInfoDrag(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  if (!data || typeof data.phase !== "string") return;

  if (data.phase === "reset") {
    clearInfoPos(infoItemId);
    infoDrag = null;
    if (infoDragTimer) { clearTimeout(infoDragTimer); infoDragTimer = null; }
    void resetInfoToToken();
    return;
  }
  if (!infoOpen || !infoGeom) return;

  var dx = typeof data.dx === "number" && isFinite(data.dx) ? data.dx : 0;
  var dy = typeof data.dy === "number" && isFinite(data.dy) ? data.dy : 0;

  if (data.phase === "start" || !infoDrag) {

    infoDrag = { base: { left: infoGeom.left, top: infoGeom.top }, itemId: infoItemId, moved: false };
    touchInfoDragTimer();
    if (data.phase === "start") return;
  }

  if (Math.abs(dx) > 1 || Math.abs(dy) > 1) infoDrag.moved = true;

  if (!infoDrag.moved) {
    if (data.phase === "end") {
      if (infoDragTimer) { clearTimeout(infoDragTimer); infoDragTimer = null; }
      infoDrag = null;
    }
    return;
  }

  var target = clampInfoPos(infoDrag.base.left + dx, infoDrag.base.top + dy, infoGeom, infoGeom.vp);
  queueInfoDrag(target);
  touchInfoDragTimer();

  if (data.phase === "end") {
    if (infoDragTimer) { clearTimeout(infoDragTimer); infoDragTimer = null; }
    writeInfoPos(infoDrag.itemId, target);
    infoDrag = null;
  }
}

async function resetInfoToToken() {
  if (!infoOpen || !infoItemId) return;
  var itemId = infoItemId;
  var cardId = infoCardId;
  var vp = await infoViewport();
  /* v2.5.8 bugfix：重锚必须用**当前窗口真实尺寸**（紧凑 400 或完整 660、以及自动收高后的高度），
   * 旧代码用 infoSize(vp) 默认 compact+700，点了「回到 token 上方」会弹回大空窗。 */
  var size = infoGeom
    ? { width: infoGeom.width, height: infoGeom.height }
    : infoSize(vp, infoMode);
  var pos = await infoAutoPos(itemId, size, vp);
  var url = infoGeom ? infoGeom.url : URL_INFO + "?v=" + encodeURIComponent(PLUGIN_VERSION) +
    "&item=" + encodeURIComponent(itemId) + "&card=" + encodeURIComponent(cardId || "") +
    "&session=" + encodeURIComponent(infoSession);

  if (!infoOpen || infoItemId !== itemId) return;
  try {
    await showInfoAt(pos, size, url, itemId, cardId, vp);
    /* v1.8.9：重锚后页面会重新 READY 要 target —— 这里也主动重发一次（两边兜底）。 */
    await publishInfoTarget(itemId, cardId);
    pageLog("info", "速览弹窗已回到 token 上方");
  } catch (e) {
    stepFail("把速览弹窗移回 token", e);
  }
}

async function selectedItem() {
  var sel = null;
  try { sel = await OBR.player.getSelection(); } catch (e) { return null; }
  if (!sel || sel.length !== 1) return null;
  try {
    var items = await OBR.scene.items.getItems([sel[0]]);
    return items && items[0] ? items[0] : null;
  } catch (e) {
    return null;
  }
}

/** 比名字用的归一化：去括号备注（token 名常带「（玩家）」）、去空白、忽略大小写。 */
function normCardName(s) {
  return String(s == null ? "" : s).replace(/[（(][^)）]*[)）]/g, "").replace(/\s+/g, "").toLowerCase();
}

/**
 * 按 token 名字找卡（v1.8.0 的名字兜底）。
 * 场景：城主删掉了卡又重新导入（卡片 id 变了），token 上还挂着旧 id。
 * 没有这层兜底时，这种 token 会被当成「没有卡」，选中时会误弹血条编辑窗（v1.7.15 的真 bug）。
 */
function findCardByName(cards, name) {
  var key = normCardName(name);
  if (!key) return null;
  var i;
  for (i = 0; i < cards.length; i++) {
    if (normCardName(cards[i] && cards[i].name) === key) return cards[i];
  }
  var loose = null;
  for (i = 0; i < cards.length; i++) {
    var cn = normCardName(cards[i] && cards[i].name);
    if (!cn) continue;
    if (cn.indexOf(key) >= 0 || key.indexOf(cn) >= 0) {
      if (!loose) loose = cards[i];
    }
  }
  return loose;
}

/**
 * 解析 token 的绑定：先按 id，再按名字（并顺手把新 id 写回去修复旧绑定）。
 * 返回 { cardId, via: "id"|"name", stale } 或 null。
 */
async function resolveBinding(item) {
  if (!item || !item.metadata) return null;
  var cards = await getCards();
  var bound = item.metadata[KEY_BIND];
  if (typeof bound === "string" && bound && findCard(cards, bound)) {
    return { cardId: bound, via: "id", stale: false, cards: cards };
  }
  var byName = findCardByName(cards, item.name);
  if (!byName) return null;
  return {
    cardId: byName.id,
    via: "name",
    stale: typeof bound === "string" && !!bound,
    cards: cards
  };
}

/** 名字兜底命中后，把正确的卡片 id 写回 token（只修不伤；失败只记日志）。 */
async function healBinding(itemId, cardId) {
  try {
    var cardBonus = await cardInitBonusOf(cardId);
    await OBR.scene.items.updateItems([itemId], function (items) {
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (!it.metadata || typeof it.metadata !== "object") it.metadata = {};
        it.metadata[KEY_BIND] = cardId;
        if (cardBonus != null) {
          var stamp = Date.now();
          it.metadata[KEY_INIT_BONUS] = { v: 1, bonus: cardBonus, cardId: cardId, updatedAt: stamp };
          var oldInit = it.metadata[KEY_INIT];
          if (oldInit && typeof oldInit === "object" && oldInit.v === INIT_META_V) {
            var upd = Object.assign({}, oldInit, { bonus: cardBonus, updatedAt: stamp });
            if (oldInit.d20 !== null && oldInit.d20 !== undefined && isFinite(Number(oldInit.d20))) {
              upd.init = initClamp(Math.round(Number(oldInit.d20)) + cardBonus, -99, 999);
            }
            it.metadata[KEY_INIT] = upd;
          }
        }
      }
    });
    pageLog("ok", "按名字修复了 token " + itemId + " 的卡片绑定 → " + cardId);
    return true;
  } catch (e) {
    pageLog("info", "修复卡片绑定失败（" + itemId + "）：" + errText(e));
    return false;
  }
}

async function boundCardId(item) {
  var hit = await resolveBinding(item);
  if (!hit) return null;
  if (hit.via === "name" && hit.stale) void healBinding(item.id, hit.cardId);
  return hit.cardId;
}

async function selectedBinding() {
  var item = await selectedItem();
  if (!item) return null;
  var hit = await resolveBinding(item);
  if (!hit) return null;
  if (hit.via === "name" && hit.stale) void healBinding(item.id, hit.cardId);
  return { itemId: item.id, cardId: hit.cardId };
}

async function openGlance(where) {
  var label = where || "工具栏「速览」";
  var bind = await selectedBinding();
  if (!bind) {
    notify("速览：" + label + " 打开的是「当前选中的 token」。先选中一枚已绑定角色卡的 token" +
      "（右键 token 可「绑定 4E NEXT 角色卡」），再点一次。", "WARNING");
    pageLog("info", label + "：当前选中的不是「已绑定角色卡的单个 token」，已提示用户先选一个");
    return false;
  }
  try {
    /* v2.5.8：已经是「完整模式 + 同一枚 token」→ 直接复用，不再关掉重开（省一次 iframe 加载）。 */
    if (infoOpen && infoMode === "full" && infoItemId === bind.itemId && infoCardId === bind.cardId) {
      stepOk(label + "：完整速览已打开（复用）");
      return true;
    }
    /* 右键「速览」= 以前的完整界面；点 token 自动弹的才是紧凑版。 */
    if (infoOpen) {
      await closeInfo();
      await new Promise(function (r) { setTimeout(r, 80); });
    }
    await openInfo(bind.itemId, bind.cardId, "full");
    stepOk(label + "：已打开完整速览（token " + bind.itemId + "）");
    return true;
  } catch (e) {
    stepFail("打开速览弹窗（" + label + "）", e);
    return false;
  }
}

var infoErrorShown = false;
/* v1.8.2：先攻条点卡片头像 → 页面先发 CH_GLANCE_SUPPRESS，1.5 秒内不自动弹速览
 * （token 仍会被选中 / 地图高亮，只是别弹窗；GM 战斗中点是设当前回合，不受影响）。 */
var suppressGlanceUntil = 0;

async function refreshInfo() {
  var item = await selectedItem();
  var selId = item && item.id ? item.id : null;
  if (selId !== hpAutoSel) {
    hpAutoSel = selId;
    hpAutoPopped = {};
    infoAutoPopped = {};
    /* v1.8.1 诊断：选中变化时才重置「自动弹过」记录。真机排查时看这行就知道是不是选择事件在抖。 */
    pageLog("info", "选中变化 → " + (selId || "无") + "（自动弹窗记录已重置）");
  }
  if (!item) {
    /* v2.5.8：点地图 / 取消选中 → 速览保持当前内容，不关窗；只关自动打开的血条编辑窗（钉住则保留）。 */
    if (winOpen["hpEdit"] && !hpEditPinned()) await closeWin("hpEdit");
    if (infoOpen) pageLog("info", "info keep（取消选中）");
    return;
  }
  /* v1.8.2：先攻条点卡片头像（页面先发 CH_GLANCE_SUPPRESS 再 select）→ 1.5 秒内不自动弹速览。
   * token 仍然被选中 / 地图高亮，只是不弹；不碰下面 hpAutoSel / hpAutoPopped / hasHpBarData 顺序。 */
  if (Date.now() < suppressGlanceUntil) return;

  var cardId = await boundCardId(item);
  if (cardId) {
    /* v2.5.8：选了绑定卡的 token → 速览接管；未钉住时关掉血条编辑窗（钉住则保持当前 token）。 */
    if (winOpen["hpEdit"] && !hpEditPinned() && hpEditTarget.itemId !== item.id) {
      await closeWin("hpEdit");
    }
    /* v1.8.5：用户手动 ✕ 关过这枚 token 的速览 → 选中不变之前不再自动弹回（先于「已开则返回」判断）。 */
    if (infoAutoPopped[item.id]) return;
    if (infoOpen && infoItemId === item.id && infoCardId === cardId) return;
    if (infoOpen) pageLog("info", "info switch target=" + item.id);
    /* v1.8.9：窗口已开、但不是这枚 token → 不关重开，交给 openInfo 只广播 target 换内容。 */
    /* 打开之前先置位：即使 openInfo 抛错也不在后续 onChange 里重试刷屏。 */
    infoAutoPopped[item.id] = true;
    try {
      await openInfo(item.id, cardId);
    } catch (e) {
      if (!infoErrorShown) {
        infoErrorShown = true;
        stepFail("打开速览弹窗", e);
      }
    }
    return;
  }

  /* v2.5.8：选中非绑卡 token / 多选 → 速览保持当前内容，不关闭。 */
  if (infoOpen) pageLog("info", "info keep（选中无卡）");
  /* v3.0（C11）：非 GM 只有自己的 token 才自动弹；locked 只影响对其他玩家的数字显示，
   * 不再阻挡 owner 编辑自己的 token。hide=true 仍不自动弹。 */
  var hpRole = "";
  var hpPid = "";
  try { hpRole = await OBR.player.getRole(); } catch (eRole) { hpRole = ""; }
  try { hpPid = await OBR.player.getId(); } catch (ePid) { hpPid = ""; }
  var hpMetaNow = item.metadata ? item.metadata[KEY_HP] : null;
  var hpLockedNow = !hpMetaNow || hpMetaNow.locked !== false;
  var hpHiddenNow = !!(hpMetaNow && hpMetaNow.hide === true);
  var isOwnerNow = !!(hpPid && item.createdUserId === hpPid);
  if (hpRole !== "GM" && hpHiddenNow) {
    if (winOpen["hpEdit"] && hpEditTarget.itemId === item.id) {
      try { await closeWin("hpEdit"); } catch (eClose) { /* 忽略 */ }
      try { notify("这枚 token 的血条已隐藏", "WARNING"); } catch (eNote) { /* 忽略 */ }
    }
    pageLog("info", "hpEdit skip（非GM/隐藏）token=" + item.id + " locked=" + hpLockedNow + " hide=" + hpHiddenNow);
    return;
  }
  if (hpRole !== "GM" && !isOwnerNow) {
    pageLog("info", "hpEdit skip（非GM/非owner）token=" + item.id);
    return;
  }
  /* v2.5.8：钉住时保持当前编辑的 token，不换 target。 */
  if (hpEditPinned() && winOpen["hpEdit"]) return;
  if (!hasHpBarData(item)) {
    if (winOpen["hpEdit"] && hpEditTarget.itemId !== item.id) await closeWin("hpEdit");
    return;
  }
  if (hpAutoPopped[item.id]) return;
  try {
    await openHpEdit(item.id);
  } catch (e) {
    stepFail("选中 token 打开血条编辑窗", e);
  }
}

var pendingRefresh = null;
