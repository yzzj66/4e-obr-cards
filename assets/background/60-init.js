/* 4eNEXT to owlbear · background 分段：先攻数据 / 存储 / 迁移 / 加值缓存（由 dev/build-background.mjs 按文件名顺序拼接；不要直接加载本段） */
/* ---- 8. 先攻数据层：normalize / 上限 40 / 写失败降级本机 ---- */
function initNorm(raw) {
  var out = { v: 1, updatedAt: 0, phase: "idle", round: 1, surprise: false, activeId: "", entries: [] };
  if (!raw || typeof raw !== "object") return out;
  out.updatedAt = initInt(raw.updatedAt, 0);
  out.phase = initPhase(raw.phase);
  out.round = Math.max(1, initInt(raw.round, 1));
  out.surprise = out.phase === "combat" ? !!raw.surprise : false;
  var src = Array.isArray(raw.entries) ? raw.entries.slice(0, INIT_MAX_ENTRIES) : [];
  var seen = {};
  for (var i = 0; i < src.length; i++) {
    var e = src[i];
    if (!e || typeof e !== "object") continue;
    var tokenId = String(e.tokenId == null ? "" : e.tokenId).trim();
    if (!tokenId || seen[tokenId]) continue;
    seen[tokenId] = true;
    var name = String(e.name == null ? "" : e.name).trim().slice(0, 40) || "未命名";
    var d20raw = initNum(e.d20, null);
    var tbraw = initNum(e.tb, null);
    out.entries.push({
      tokenId: tokenId,
      name: name,

      init: initClamp(initNum(e.init, 0), -99, 999),
      bonus: initClamp(initInt(e.bonus, 0), -99, 999),
      /* v2.5：d20 手填范围与页面 normalizeInitiative 一致（0~99；正常投骰仍是 1~20），
       * 否则后台读到玩家手填的 0 / 99 会被夹回 1 / 20，名单数字对不上。 */
      d20: d20raw === null ? null : initClamp(Math.round(d20raw), 0, 99),
      tb: tbraw === null ? null : initClamp(tbraw, 0.001, 0.999),
      hidden: !!e.hidden,
      ownerId: String(e.ownerId == null ? "" : e.ownerId),
      updatedAt: initInt(e.updatedAt, 0)
    });
  }
  var wanted = String(raw.activeId == null ? "" : raw.activeId);
  var hit = null;
  for (var j = 0; j < out.entries.length; j++) if (out.entries[j].tokenId === wanted) hit = out.entries[j];
  out.activeId = hit ? hit.tokenId : (out.entries[0] ? out.entries[0].tokenId : "");
  if (!out.entries.length) out.round = 1;
  return out;
}

function initSortEntries(list) {
  return list.slice().sort(function (a, b) {
    var d = initNum(b.init, 0) - initNum(a.init, 0);
    if (d) return d;
    var t = initTbOf(a) - initTbOf(b);
    if (t) return t;
    return String(a.name).localeCompare(String(b.name), "zh-CN") || (initInt(a.updatedAt, 0) - initInt(b.updatedAt, 0));
  });
}

function initTiebreak(bonus) {
  var m = typeof bonus === "number" && isFinite(bonus) ? bonus : 0;
  var base = 0.5 - m * 0.01 + Math.random() * 0.008;
  return Math.round(Math.max(0.001, Math.min(0.999, base)) * 1e6) / 1e6;
}

function initLocalFallback() {
  try {
    var raw = localStorage.getItem(INIT_LS_FALLBACK);
    if (!raw) return null;
    var box = JSON.parse(raw);
    var st = box && box.state ? box.state : box;
    if (!st || typeof st !== "object") return null;
    var out = initNorm(st);
    out.entries = initSortEntries(out.entries);
    return out.entries.length ? out : null;
  } catch (e) {
    return null;
  }
}

/* ---- 8b. v2.5 存储层：每 token 一条 init 元数据 + 场景 combat（与 assets/initiative.js 同口径） ----
 * token.metadata[KEY_INIT] = { v:2, d20, bonus, init, tb, hidden, ownerId, updatedAt }
 *   （init = 合计；拖拽排序的中点是小数，必须原样落盘，否则一刷新顺序回退）
 * scene.metadata[KEY_COMBAT] = { v:1, phase, round, surprise, activeId, updatedAt, migratedAt? }
 * 旧整份名单 KEY_INITIATIVE 只读回退；GM 启动迁移后清空（本机备份 4enext/init-backup/<roomId>）。 */

function initCombatNorm(raw) {
  var phase = initPhase(raw && raw.phase);
  return {
    v: COMBAT_META_V,
    phase: phase,
    round: Math.max(1, initInt(raw && raw.round, 1)),
    surprise: phase === "combat" ? !!(raw && raw.surprise) : false,
    activeId: String(raw && raw.activeId ? raw.activeId : ""),
    updatedAt: initInt(raw && raw.updatedAt, 0),
    migratedAt: initInt(raw && raw.migratedAt, 0)
  };
}

async function initReadCombat() {
  try {
    var scene = {};
    try { scene = (await OBR.scene.getMetadata()) || {}; } catch (eS) { scene = {}; }
    return initCombatNorm(scene ? scene[KEY_COMBAT] : null);
  } catch (e) {
    return initCombatNorm(null);
  }
}

/** 内部 entry → token 元数据（v2）。 */
function initMetaFromEntry(entry, updatedAt) {
  return {
    v: INIT_META_V,
    d20: entry.d20 === null || entry.d20 === undefined ? null : initClamp(initInt(entry.d20, 0), 0, 99),
    bonus: initClamp(initInt(entry.bonus, 0), -99, 999),
    init: initClamp(initNum(entry.init, 0), -99, 999),
    tb: entry.tb === null || entry.tb === undefined ? null : initClamp(initNum(entry.tb, 0.5), 0.001, 0.999),
    hidden: !!entry.hidden,
    ownerId: String(entry.ownerId == null ? "" : entry.ownerId),
    updatedAt: initInt(updatedAt, Date.now())
  };
}

function initEntryFromMeta(item, meta) {
  var bonus = initClamp(initInt(meta.bonus, 0), -99, 999);
  var d20raw = initNum(meta.d20, null);
  var d20 = d20raw === null ? null : initClamp(Math.round(d20raw), 0, 99);
  var initRaw = initNum(meta.init, null);
  var init = initRaw === null ? initClamp((d20 === null ? 0 : d20) + bonus, -99, 999) : initClamp(initRaw, -99, 999);
  var tbraw = initNum(meta.tb, null);
  return {
    tokenId: String(item && item.id ? item.id : ""),
    name: String((item && item.name) || "未命名").trim().slice(0, 40) || "未命名",
    init: init,
    bonus: bonus,
    d20: d20,
    tb: tbraw === null ? null : initClamp(tbraw, 0.001, 0.999),
    hidden: !!meta.hidden,
    ownerId: String((item && item.createdUserId) || meta.ownerId || ""),
    updatedAt: initInt(meta.updatedAt, 0)
  };
}

/** 场景 items → 条目数组（只认 IMAGE + v2 元数据），按 initSortEntries 排序、上限 40。 */
function initEntriesFromItems(items) {
  var out = [];
  var seen = {};
  for (var i = 0; i < (items || []).length; i++) {
    var it = items[i];
    if (!it || it.type !== "IMAGE" || !it.id) continue;
    if (seen[String(it.id)]) continue;
    var m = it.metadata ? it.metadata[KEY_INIT] : null;
    if (!m || typeof m !== "object" || m.v !== INIT_META_V) continue;
    seen[String(it.id)] = true;
    out.push(initEntryFromMeta(it, m));
  }
  out = initSortEntries(out);
  return out.slice(0, INIT_MAX_ENTRIES);
}

/** 迁移前过渡：旧「房间/场景整份名单」按 updatedAt 取新（没有 entries 视为没有）。 */
async function initReadLegacy() {
  var room = {};
  var scene = {};
  try { room = (await OBR.room.getMetadata()) || {}; } catch (eR) { room = {}; }
  try { scene = (await OBR.scene.getMetadata()) || {}; } catch (eS) { scene = {}; }
  var rawRoom = room ? room[KEY_INITIATIVE] : null;
  var rawScene = scene ? scene[KEY_INITIATIVE] : null;
  var atRoom = rawRoom && typeof rawRoom.updatedAt === "number" ? rawRoom.updatedAt : -1;
  var atScene = rawScene && typeof rawScene.updatedAt === "number" ? rawScene.updatedAt : -1;
  var raw = atScene > atRoom ? rawScene : rawRoom;
  if (!raw || !Array.isArray(raw.entries) || !raw.entries.length) return null;
  return { raw: raw, room: rawRoom, scene: rawScene, store: atScene > atRoom ? "scene" : "room" };
}

function initCombatHasData(c) {
  return !!(c && (c.migratedAt > 0 || c.updatedAt > 0 || c.activeId || c.phase !== "idle" || c.round > 1 || c.surprise));
}

/** token 元数据 + 场景战斗态 → 内部 state（activeId 失效回退第一张）。 */
function initStateFromStorage(entries, combat) {
  var st = initNorm({
    v: 1,
    updatedAt: combat.updatedAt,
    phase: combat.phase,
    round: combat.round,
    surprise: combat.surprise,
    activeId: combat.activeId,
    entries: entries
  });
  st.entries = initSortEntries(st.entries);
  return st;
}

/** 迁移前过渡：旧整份名单 + 场景战斗态（若写过）。 */
function initStateFromLegacy(raw, combat) {
  var merged = {};
  for (var k in raw) if (Object.prototype.hasOwnProperty.call(raw, k)) merged[k] = raw[k];
  if (initCombatHasData(combat)) {
    merged.phase = combat.phase;
    merged.round = combat.round;
    merged.surprise = combat.surprise;
    if (combat.activeId) merged.activeId = combat.activeId;
    if (initInt(combat.updatedAt, 0) > initInt(raw.updatedAt, 0)) merged.updatedAt = combat.updatedAt;
  }
  var st = initNorm(merged);
  st.entries = initSortEntries(st.entries);
  st.legacy = true;
  return st;
}

async function initRead() {
  try {
    var items = [];
    try { items = await OBR.scene.items.getItems(); } catch (eItems) { items = []; }
    var entries = initEntriesFromItems(items);
    var combat = await initReadCombat();
    if (!entries.length) {
      var legacy = await initReadLegacy();
      /* v3.0：已经迁移过（combat.migratedAt）就说明 token 是真源；
       * 此时空名单不能再去读旧整份名单，否则「移出最后一条」会被旧名单复活。 */
      if (legacy && !combat.migratedAt) return initStateFromLegacy(legacy.raw, combat);
      return initLocalFallback() || initStateFromStorage([], combat);
    }
    return initStateFromStorage(entries, combat);
  } catch (e) {
    pageLog("err", "读取先攻失败：" + errText(e));
    return initLocalFallback() || initStateFromStorage([], initCombatNorm(null));
  }
}

function initMetaEqual(cur, want) {
  if (!cur || typeof cur !== "object" || cur.v !== INIT_META_V) return false;
  var d20same = (cur.d20 === null || cur.d20 === undefined) ? (want.d20 === null || want.d20 === undefined) : cur.d20 === want.d20;
  var tbsame = (cur.tb === null || cur.tb === undefined) ? (want.tb === null || want.tb === undefined) : cur.tb === want.tb;
  return d20same && tbsame &&
    initInt(cur.bonus, 0) === initInt(want.bonus, 0) &&
    initNum(cur.init, 0) === initNum(want.init, 0) &&
    !!cur.hidden === !!want.hidden &&
    String(cur.ownerId || "") === String(want.ownerId || "");
}

function initCombatEqual(cur, want) {
  return cur.phase === want.phase && initInt(cur.round, 1) === initInt(want.round, 1) &&
    !!cur.surprise === !!want.surprise && String(cur.activeId || "") === String(want.activeId || "");
}

/**
 * 一次差异写：只 update 真正变了的 token、删掉已移出名单的 token 元数据、combat 变了才写 scene。
 * 两名客户端同时改不同 token 时各写各的；同一 token 并发仍是后写覆盖（风险见 docs/NOTES.md）。
 */
async function initPersistOnce(next, items) {
  var byId = {};
  for (var i = 0; i < (items || []).length; i++) {
    var it = items[i];
    if (it && it.id && it.type === "IMAGE") byId[String(it.id)] = it;
  }
  var want = {};
  for (var j = 0; j < next.entries.length; j++) {
    var e = next.entries[j];
    if (!e || !e.tokenId || !byId[e.tokenId]) continue; /* token 不在当前场景：没法写 */
    want[e.tokenId] = initMetaFromEntry(e, next.updatedAt);
  }
  var upserts = [];
  for (var id in want) {
    if (!Object.prototype.hasOwnProperty.call(want, id)) continue;
    var cur = byId[id].metadata ? byId[id].metadata[KEY_INIT] : null;
    if (!initMetaEqual(cur, want[id])) upserts.push(id);
  }
  var deletes = [];
  for (var did in byId) {
    if (!Object.prototype.hasOwnProperty.call(byId, did)) continue;
    var cur2 = byId[did].metadata ? byId[did].metadata[KEY_INIT] : null;
    if (cur2 && typeof cur2 === "object" && cur2.v === INIT_META_V && !want[did]) deletes.push(did);
  }
  var entriesOk = true;
  var tokenError = null;
  var changed = upserts.concat(deletes);
  if (changed.length) {
    try {
      await OBR.scene.items.updateItems(changed, function (drafts) {
        for (var d = 0; d < drafts.length; d++) {
          var itd = drafts[d];
          if (!itd || !itd.id) continue;
          if (!itd.metadata || typeof itd.metadata !== "object") itd.metadata = {};
          if (want[itd.id]) {
            itd.metadata[KEY_INIT] = want[itd.id];
            itd.metadata[KEY_INIT_BONUS] = {
              v: 1, bonus: want[itd.id].bonus,
              cardId: itd.metadata[KEY_BIND] || "",
              updatedAt: Date.now()
            };
          } else {
            var prevInit = itd.metadata[KEY_INIT];
            if (prevInit && typeof prevInit === "object" && prevInit.v === INIT_META_V) {
              /* v2.5.8：移出先攻时把加值留成旧版缓存（{bonus,cardId}），
               * 否则重新加入时会丢角色卡先攻加值（变成 0）。 */
              itd.metadata[KEY_INIT] = {
                bonus: Math.round(Number(prevInit.bonus) || 0),
                cardId: itd.metadata[KEY_BIND] || "",
                updatedAt: Date.now()
              };
              itd.metadata[KEY_INIT_BONUS] = {
                v: 1, bonus: Math.round(Number(prevInit.bonus) || 0),
                cardId: itd.metadata[KEY_BIND] || "",
                updatedAt: Date.now()
              };
            } else {
              delete itd.metadata[KEY_INIT];
            }
          }
        }
      });
    } catch (eTok) {
      entriesOk = false;
      tokenError = eTok;
    }
  }
  var curCombat = await initReadCombat();
  var nextCombat = {
    v: COMBAT_META_V,
    phase: next.phase,
    round: next.round,
    surprise: next.surprise,
    activeId: next.activeId,
    updatedAt: next.updatedAt,
    migratedAt: curCombat.migratedAt
  };
  var combatOk = true;
  var combatError = null;
  if (!initCombatEqual(curCombat, nextCombat)) {
    try {
      await OBR.scene.setMetadata({ [KEY_COMBAT]: nextCombat });
    } catch (eCombat) {
      combatOk = false;
      combatError = eCombat;
    }
  }
  return {
    entriesOk: entriesOk, combatOk: combatOk, tokenError: tokenError, combatError: combatError,
    wrote: changed.length, skipped: next.entries.length - Object.keys(want).length
  };
}

/**
 * 写先攻（v2.5：差异写 token metadata + 场景 combat）。
 * 成功 → 清本机降级副本；一条 token 元数据都写不进 → 暂存本机 + **ERROR**（不静默），返回状态带 .local = true。
 * 场景 combat 写不进但 token 写成功 → GM 弹 WARNING（名单已共享，回合指针读取端会回退第一张）。
 */
async function initWrite(state) {
  var next = initNorm(state);
  next.entries = initSortEntries(next.entries);
  next.updatedAt = Date.now();
  var role = "";
  try { role = await OBR.player.getRole(); } catch (eRole) { role = ""; }
  var items = null;
  try { items = await OBR.scene.items.getItems(); } catch (eItems) { items = null; }
  var res = items ? await initPersistOnce(next, items) : null;
  if (res && !res.entriesOk) {
    try { items = await OBR.scene.items.getItems(); } catch (eItems2) { items = null; }
    if (items) res = await initPersistOnce(next, items);
  }
  pageLog("info", "init write entries=" + next.entries.length + " changed=" + (res ? res.wrote : 0) +
    " skipped=" + (res ? res.skipped : 0) + " combatOk=" + (res ? res.combatOk : false));
  if (res && res.entriesOk) {
    next.store = "token";
    void syncInitFlagMirror(next);
    try { localStorage.removeItem(INIT_LS_FALLBACK); } catch (eClr) { /* 忽略 */ }
    if (!res.combatOk && role === "GM") {
      notify("先攻条目已保存，但战斗状态（场景数据）没写进去：" + errText(res.combatError) +
        "。回合指针可能不同步", "WARNING");
    }
    if (res.skipped > 0) {
      pageLog("warn", "先攻写入：有 " + res.skipped + " 条旧名单条目的 token 不在当前场景，没有落盘（迁移前过渡）");
    }
    return next;
  }
  var msg = res && res.tokenError ? errText(res.tokenError) : "场景 items 读不到";
  try {
    safeLocalSet(INIT_LS_FALLBACK, JSON.stringify({ v: 1, updatedAt: Date.now(), state: next }));
  } catch (e3) { /* 忽略 */ }
  notify("先攻没能写进 token / 场景数据（" + msg + "）：已暂存在本机。", "ERROR");
  pageLog("err", "先攻写入失败（" + msg + "）：已暂存到本机");
  next.local = true;
  return next;
}

/* v2.5.8：把「是否已在先攻」布尔镜像写回 token metadata（右键菜单互斥用，2 段 key 稳定）。
 * GM 可写全桌；玩家只写自己创建的 token（场景 item 权限所致）。 */
async function syncInitFlagMirror(state) {
  try {
    var role = "";
    try { role = await OBR.player.getRole(); } catch (eR) { role = ""; }
    var myId = "";
    if (role !== "GM") { try { myId = await OBR.player.getId(); } catch (eI) { myId = ""; } }
    var items = await OBR.scene.items.getItems();
    var want = {};
    for (var i = 0; i < state.entries.length; i++) want[String(state.entries[i].tokenId)] = true;
    var fix = [];
    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      if (!it || it.type !== "IMAGE" || !it.id) continue;
      if (role !== "GM" && (!myId || it.createdUserId !== myId)) continue;
      var has = !!(it.metadata && it.metadata[KEY_IN_INIT] === true);
      var should = !!want[String(it.id)];
      if (has !== should) fix.push(String(it.id));
    }
    if (!fix.length) return;
    await OBR.scene.items.updateItems(fix, function (drafts) {
      for (var d = 0; d < drafts.length; d++) {
        var itd = drafts[d];
        if (!itd || !itd.id) continue;
        if (!itd.metadata || typeof itd.metadata !== "object") itd.metadata = {};
        if (want[String(itd.id)]) itd.metadata[KEY_IN_INIT] = true;
        else delete itd.metadata[KEY_IN_INIT];
      }
    });
  } catch (eFlag) {
    pageLog("warn", "in-init 镜像同步失败（菜单互斥可能暂时不准）：" + errText(eFlag));
  }
}

/* ---- 8c. v2.5 迁移：旧整份名单 → token metadata + 场景 combat（GM 启动时做一次） ---- */
var initMigrateBusy = false;

function initRoomId() {
  try { if (OBR.room && typeof OBR.room.id === "string" && OBR.room.id) return OBR.room.id; } catch (e) { /* 忽略 */ }
  return "default";
}
function initBackupKey() { return LS_INIT_BACKUP_PREFIX + initRoomId(); }

function initBackupLegacyOnce(roomRaw, sceneRaw) {
  try {
    var key = initBackupKey();
    if (localStorage.getItem(key)) return true; /* 第一份最完整，别覆盖 */
    safeLocalSet(key, JSON.stringify({ v: 1, at: Date.now(), room: roomRaw || null, scene: sceneRaw || null }));
    return true;
  } catch (e) {
    pageLog("err", "备份旧先攻名单失败（不影响迁移）：" + errText(e));
    return false;
  }
}

function initEmptyLegacy() {
  return { v: 1, updatedAt: Date.now(), phase: "idle", round: 1, surprise: false, activeId: "", entries: [] };
}

/**
 * 迁移（只做一次）：旧 entries 逐条写进对应 token metadata + 写 combat scene metadata +
 * localStorage 备份旧数据（4enext/init-backup/<roomId>）后清空旧房间 / 场景键。
 * 失败保留旧数据并 NOTIFY WARNING（token 已写但 combat 没写成也不清旧键，下次启动重试）。
 */
async function migrateInitiativeFromLegacy() {
  if (initMigrateBusy) return { ok: false, skipped: true, reason: "busy" };
  initMigrateBusy = true;
  try {
    var role = "";
    try { role = await OBR.player.getRole(); } catch (eRole) { role = ""; }
    if (role !== "GM") return { ok: false, skipped: true, reason: "role" };
    /* 场景没就绪时 items 读不到 → 「token 都不在当前场景」的误报，等 scene.onReadyChange 再来。 */
    if (!(await sceneReady())) return { ok: false, skipped: true, reason: "scene" };
    var legacy = await initReadLegacy();
    if (!legacy) return { ok: false, skipped: true, reason: "empty" };
    var combat = await initReadCombat();
    if (combat.migratedAt) return { ok: false, skipped: true, reason: "migrated" };
    var state = initNorm(legacy.raw);
    if (!state.entries.length) return { ok: false, skipped: true, reason: "empty" };
    var items = [];
    try { items = await OBR.scene.items.getItems(); } catch (eItems) { items = []; }
    var byId = {};
    for (var i = 0; i < items.length; i++) {
      if (items[i] && items[i].type === "IMAGE" && items[i].id) byId[String(items[i].id)] = items[i];
    }
    initBackupLegacyOnce(legacy.room, legacy.scene);
    var want = {};
    var skipped = 0;
    var stamp = state.updatedAt > 0 ? state.updatedAt : Date.now();
    for (var j = 0; j < state.entries.length; j++) {
      var e = state.entries[j];
      if (!byId[e.tokenId]) { skipped++; continue; } /* 不在当前场景：留在本机备份里 */
      want[e.tokenId] = initMetaFromEntry(e, stamp);
    }
    var ids = Object.keys(want);
    if (!ids.length) {
      notify("先攻数据迁移：旧名单里的 token 都不在当前场景，已备份到本机（" + initBackupKey() + "），旧名单保留", "WARNING");
      return { ok: false, migrated: 0, skipped: skipped, reason: "no-token" };
    }
    try {
      await OBR.scene.items.updateItems(ids, function (drafts) {
        for (var d = 0; d < drafts.length; d++) {
          var itd = drafts[d];
          if (!itd || !itd.id) continue;
          var meta = want[itd.id];
          if (!meta) continue;
          if (!itd.metadata || typeof itd.metadata !== "object") itd.metadata = {};
          itd.metadata[KEY_INIT] = meta;
        }
      });
    } catch (eTok) {
      notify("先攻数据迁移失败（token 元数据写不进去，旧名单保留未动）：" + errText(eTok), "WARNING");
      pageLog("err", "先攻迁移：写 token 元数据失败 " + errText(eTok));
      return { ok: false, migrated: 0, skipped: skipped, reason: "token-write", error: eTok };
    }
    var migratedAt = Date.now();
    try {
      await OBR.scene.setMetadata({
        [KEY_COMBAT]: {
          v: COMBAT_META_V, phase: state.phase, round: state.round, surprise: state.surprise,
          activeId: state.activeId, updatedAt: migratedAt, migratedAt: migratedAt
        }
      });
    } catch (eCombat) {
      notify("先攻数据迁移失败（场景战斗状态写不进去，旧名单保留未动）：" + errText(eCombat), "WARNING");
      pageLog("err", "先攻迁移：写场景 combat 失败 " + errText(eCombat));
      return { ok: false, migrated: ids.length, skipped: skipped, reason: "combat-write", error: eCombat };
    }
    var cleared = true;
    try {
      await OBR.room.setMetadata({ [KEY_INITIATIVE]: initEmptyLegacy() });
    } catch (eClear) {
      cleared = false;
      pageLog("err", "清理旧房间先攻名单失败：" + errText(eClear));
    }
    if (legacy.scene) {
      try { await OBR.scene.setMetadata({ [KEY_INITIATIVE]: initEmptyLegacy() }); }
      catch (eClear2) { /* 场景里那份只是兜底副本，token 已是真源 */ }
    }
    if (!cleared) notify("先攻已迁移到 token metadata，但旧房间名单没清掉（下次启动会再试）", "WARNING");
    pageLog("info", "先攻迁移完成：token " + ids.length + " 条" +
      (skipped ? "，跳过 " + skipped + " 条（不在当前场景）" : "") +
      "；旧数据备份 localStorage[" + initBackupKey() + "]");
    return { ok: true, migrated: ids.length, skipped: skipped };
  } catch (eAll) {
    notify("先攻数据迁移失败：" + errText(eAll), "WARNING");
    pageLog("err", "先攻迁移异常：" + errText(eAll));
    return { ok: false, reason: "error", error: eAll };
  } finally {
    initMigrateBusy = false;
  }
}

function initRollD20() {
  return Math.floor(Math.random() * 20) + 1;
}

function initBonusOf(item) {
  var m = item && item.metadata ? item.metadata[KEY_INIT] : null;
  /* v2.5 兼容：v1.2 时代 token 上是**一个数字**（先攻加值），按加值读。 */
  if (typeof m === "number" && isFinite(m)) return initClamp(Math.round(m), -99, 999);
  /* v3.0：v2 条目优先；旧缓存可能被并发覆盖或清掉，独立缓存作为下一次加入的依据。 */
  if (m && typeof m === "object" && m.v === INIT_META_V && typeof m.bonus === "number" && isFinite(m.bonus)) {
    return initClamp(Math.round(m.bonus), -99, 999);
  }
  var cached = item && item.metadata ? item.metadata[KEY_INIT_BONUS] : null;
  if (cached && typeof cached === "object" && typeof cached.bonus === "number" && isFinite(cached.bonus)) {
    return initClamp(Math.round(cached.bonus), -99, 999);
  }
  if (m && typeof m === "object" && typeof m.bonus === "number" && isFinite(m.bonus)) {
    return initClamp(Math.round(m.bonus), -99, 999);
  }
  return 0;
}

/* v2.5.8：token 上没有先攻加值缓存（玩家自己新加 token / 旧数据）时，从绑定角色卡现算。
 * 复用页面里的 initiativeBonus（动态 import 同一份 glance.js + rules.js），失败就返回 null。 */
async function cardInitBonusOf(cardId) {
  if (!cardId) return null;
  try {
    var cards = await getCards();
    var card = findCard(cards, cardId);
    if (!card || !card.char) return null;
    var base = new URL("assets/glance.js?v=" + encodeURIComponent(PLUGIN_VERSION), location.href).href;
    var rulesUrl = new URL("data/rules.js?v=" + encodeURIComponent(PLUGIN_VERSION), location.href).href;
    var mod = await import(base);
    var rulesMod = await import(rulesUrl);
    if (!mod || typeof mod.initiativeBonus !== "function") return null;
    var n = Math.round(mod.initiativeBonus(card.char, rulesMod && rulesMod.RULES));
    return isFinite(n) ? initClamp(n, -99, 999) : null;
  } catch (e) {
    pageLog("warn", "从角色卡算先攻失败：" + errText(e));
    return null;
  }
}

/* v2.5.8：token 上「备团先攻预设」（血条编辑窗填写，合计值）；没有则 null。 */
var KEY_INIT_PRESET = NS + "/init-preset";
function initPresetOf(item) {
  try {
    var raw = item && item.metadata ? item.metadata[KEY_INIT_PRESET] : null;
    var n = Math.round(Number(raw && raw.v != null ? raw.v : raw));
    if (!isFinite(n) || n < 1 || n > 99) return null;
    return n;
  } catch (e) { return null; }
}

async function initAdd(item, hidden) {
  if (!item || !item.id) return null;
  var state = await initRead();
  var cards = await getCards();
  var cardId = item.metadata ? item.metadata[KEY_BIND] : null;
  var cachedBonus = item.metadata ? item.metadata[KEY_INIT_BONUS] : null;
  if ((!cardId || typeof cardId !== "string") && cachedBonus && typeof cachedBonus.cardId === "string" && cachedBonus.cardId) {
    cardId = cachedBonus.cardId;
  }
  var card = typeof cardId === "string" ? findCard(cards, cardId) : null;
  var name = String(item.name || (card && card.name) || "未命名").trim().slice(0, 40) || "未命名";
  var bonus = initBonusOf(item);
  var preset = initPresetOf(item); /* v2.5.8：血条窗里存的备团**先攻加值** */
  if (preset != null) bonus = preset;
  if (preset == null && !bonus && cardId) {
    var cardBonus = await cardInitBonusOf(cardId);
    if (cardBonus != null) bonus = cardBonus;
  }
  var ownerId = String(item.createdUserId || "");
  var idx = -1;
  for (var i = 0; i < state.entries.length; i++) {
    if (state.entries[i].tokenId === item.id) { idx = i; break; }
  }
  var entry = null;
  if (idx >= 0) {
    var old = state.entries[idx];
    entry = {
      tokenId: old.tokenId,
      name: name || old.name,
      init: old.d20 == null ? old.init : Math.round(Number(old.d20)) + bonus,
      bonus: bonus,
      d20: old.d20,
      tb: old.tb,
      hidden: !!(old.hidden || hidden),
      ownerId: ownerId || old.ownerId,
      updatedAt: Date.now()
    };
    state.entries[idx] = entry;
  } else {
    if (state.entries.length >= INIT_MAX_ENTRIES) {
      notify("先攻已经有 " + INIT_MAX_ENTRIES + " 条了（房间数据上限）：先清掉几个再加", "WARNING");
      return null;
    }

    var d20 = initRollD20();
    entry = {
      tokenId: item.id,
      name: name,
      init: d20 + bonus,
      bonus: bonus,
      d20: d20,
      tb: initTiebreak(bonus),
      hidden: !!hidden,
      ownerId: ownerId,
      updatedAt: Date.now()
    };
    state.entries.push(entry);
    state.entries = initSortEntries(state.entries);
  }
  if (!state.activeId && state.entries.length) state.activeId = state.entries[0].tokenId;
  var next = await initWrite(state);
  return { state: next, entry: entry, persisted: !next.local };
}

function initRemove(state, tokenId) {
  var out = initNorm(JSON.parse(JSON.stringify(state || {})));
  var id = String(tokenId == null ? "" : tokenId);
  var idx = -1;
  for (var i = 0; i < out.entries.length; i++) {
    if (out.entries[i].tokenId === id) { idx = i; break; }
  }
  if (idx < 0) return out;
  var wasActive = out.entries[idx].tokenId === out.activeId;
  out.entries.splice(idx, 1);
  if (!out.entries.length) {
    out.activeId = "";
    out.round = 1;
  } else if (wasActive) {
    out.activeId = out.entries[Math.min(idx, out.entries.length - 1)].tokenId;
  }
  out.updatedAt = Date.now();
  return out;
}

function initMissingIds(state, alive) {
  var has = {};
  if (Array.isArray(alive)) {
    for (var i = 0; i < alive.length; i++) has[String(alive[i])] = true;
  } else if (alive && typeof alive === "object") {
    for (var k in alive) if (Object.prototype.hasOwnProperty.call(alive, k) && alive[k]) has[String(k)] = true;
  }
  var out = [];
  var list = state && Array.isArray(state.entries) ? state.entries : [];
  for (var j = 0; j < list.length; j++) {
    if (list[j] && list[j].tokenId && !has[String(list[j].tokenId)]) out.push(String(list[j].tokenId));
  }
  return out;
}

function initPrune(state, alive) {
  var out = initNorm(JSON.parse(JSON.stringify(state || {})));
  var missing = initMissingIds(out, alive);
  for (var i = 0; i < missing.length; i++) out = initRemove(out, missing[i]);
  if (missing.length) out.updatedAt = Date.now();
  return out;
}

var initKnownTokens = {};
var initPruneBusy = false;
var initPruneTimer = null;
var initPruneMuteUntil = 0;

function initRememberItems(items) {
  var next = {};
  for (var i = 0; i < items.length; i++) {
    if (items[i] && items[i].id) next[String(items[i].id)] = true;
  }
  initKnownTokens = next;
  return next;
}

async function refreshInitKnownTokens() {
  initPruneMuteUntil = Date.now() + 1200;
  try {
    var items = await OBR.scene.items.getItems();
    initRememberItems(items || []);
  } catch (e) {  }
}

function scheduleInitPrune() {
  if (initPruneTimer) return;
  initPruneTimer = setTimeout(function () {
    initPruneTimer = null;
    void pruneMissingInitEntries();
  }, 400);
}

async function pruneMissingInitEntries() {
  if (initPruneBusy) return 0;
  if (Date.now() < initPruneMuteUntil) return 0;

  if (initBusy) return 0;
  initPruneBusy = true;
  try {
    var role = "";
    try { role = await OBR.player.getRole(); } catch (e) { role = ""; }
    if (role !== "GM") return 0;
    /* v2.5：条目就存在 token 元数据上 —— token 被删 = 条目自然消失，不需要再清整份名单。
     * 这里只保留一件事：战斗态当前回合指针指向的 token 已失效时，写回第一张（游标顺移）。 */
    var state = await initRead();
    if (!state.entries.length) return 0;
    var items = [];
    try { items = await OBR.scene.items.getItems(); } catch (e2) { return 0; }
    var alive = {};
    for (var i = 0; i < items.length; i++) if (items[i] && items[i].id) alive[String(items[i].id)] = true;
    initKnownTokens = alive;
    if (state.phase !== "combat") return 0;
    var combat = await initReadCombat();
    var active = String(combat.activeId || "");
    if (active && alive[active]) return 0;
    var next = state;
    next.activeId = state.entries[0].tokenId;
    next.updatedAt = Date.now();
    await initWrite(next);
    stepOk("先攻当前回合清理：原 activeId 已失效 → 指向第一张");
    return 1;
  } finally {
    initPruneBusy = false;
  }
}

/* v2.5.8：GM 收到玩家的「加入先攻」请求 —— 校验 token 归属后代写。 */
async function onInitJoinRequest(ev) {
  try {
    var role = await OBR.player.getRole();
    if (role !== "GM") return;
    var d = ev && ev.data !== undefined ? ev.data : ev;
    var itemId = d && typeof d.itemId === "string" ? d.itemId : "";
    var op = d && typeof d.op === "string" ? d.op : "join";
    if (!itemId) return;
    var sender = ev && ev.playerId ? String(ev.playerId) : "";
    var item = null;
    try { item = (await OBR.scene.items.getItems([itemId]))[0] || null; } catch (eGet) { item = null; }
    if (!item) {
      sendInitJoinAck(sender, false, "这枚 token 已经不在了");
      return;
    }
    if (!sender || item.createdUserId !== sender) {
      sendInitJoinAck(sender, false, (op === "leave" ? "只能移出自己创建的 token" : "只能加入自己创建的 token"));
      return;
    }
    if (op === "leave") {
      var stL = await initRead();
      var hasL = false;
      for (var li = 0; li < stL.entries.length; li++) if (stL.entries[li].tokenId === itemId) { hasL = true; break; }
      if (!hasL) { sendInitJoinAck(sender, true, "已经不在先攻里了"); return; }
      var nextL = initRemove(stL, itemId);
      await initWrite(nextL);
      sendInitJoinAck(sender, true, "已移出先攻：" + (item.name || "token"));
      return;
    }
    var state = await initRead();
    var exists = false;
    for (var i = 0; i < state.entries.length; i++) if (state.entries[i].tokenId === itemId) { exists = true; break; }
    if (exists) {
      sendInitJoinAck(sender, true, "已经在先攻里了");
      return;
    }
    var res = await initAdd(item, false);
    if (!res) {
      sendInitJoinAck(sender, false, "先攻已满或写入失败");
      return;
    }
    initKnownTokens[String(itemId)] = true;
    sendInitJoinAck(sender, true, "已加入先攻：" + res.entry.name);
  } catch (e) {
    pageLog("err", "玩家请求加入先攻失败：" + errText(e));
  }
}

function sendInitJoinAck(toPlayerId, ok, message) {
  try {
    OBR.broadcast.sendMessage(CH_INIT_JOIN_ACK, { to: toPlayerId, ok: !!ok, message: message || "", at: Date.now() }, { destination: "ALL" });
  } catch (e) { /* 忽略 */ }
}

async function onInitJoinAck(ev) {
  try {
    var d = ev && ev.data !== undefined ? ev.data : ev;
    if (!d || typeof d !== "object" || !d.to) return;
    var myId = "";
    try { myId = await OBR.player.getId(); } catch (e) { myId = ""; }
    if (!myId || String(d.to) !== myId) return;
    if (initJoinTimer) { clearTimeout(initJoinTimer); initJoinTimer = null; }
    if (d.ok) pageLog("info", String(d.message || "已加入先攻"));
    else notify(String(d.message || "加入先攻失败"), "WARNING");
  } catch (e2) { /* 忽略 */ }
}

async function onInitRemoveClick(context) {
  try {
    var role = await OBR.player.getRole();
    var picked = context && context.items && context.items[0] ? context.items[0] : null;
    /* v2.5.8（照 Full Suite）：玩家也能移出自己的 token —— 直接删自己 token 上的先攻元数据，
     * 写不进再请求城主代删。别人的 token 仍然只能 GM 动。 */
    if (role !== "GM") {
      if (!picked || !picked.id) { notify("没有读到选中的 token", "WARNING"); return; }
      var freshR = null;
      try { freshR = (await OBR.scene.items.getItems([picked.id]))[0] || null; } catch (eR) { freshR = null; }
      var myIdR = "";
      try { myIdR = await OBR.player.getId(); } catch (eIdR) { myIdR = ""; }
      if (!myIdR || !freshR || freshR.createdUserId !== myIdR) {
        notify("只能把自己创建的 token 移出先攻；别人的 token 请让城主操作", "WARNING");
        return;
      }
      try {
        var stR = await initRead();
        var hasR = false;
        for (var ri = 0; ri < stR.entries.length; ri++) if (stR.entries[ri].tokenId === picked.id) { hasR = true; break; }
        if (!hasR) { notify("「" + (picked.name || "这枚 token") + "」已经不在先攻里了", "WARNING"); return; }
        var resR = await initWrite(initRemove(stR, picked.id));
        if (resR && !resR.local) { pageLog("info", "玩家移出先攻成功 item=" + picked.id); return; }
      } catch (eDirectR) {
        pageLog("err", "玩家直接移出先攻失败，回退请求城主：" + errText(eDirectR));
      }
      try {
        OBR.broadcast.sendMessage(CH_INIT_JOIN, { op: "leave", itemId: picked.id, at: Date.now() }, { destination: "ALL" });
        pageLog("info", "已向城主请求移出先攻 item=" + picked.id);
      } catch (eJoinR) {
        notify("移出先攻的请求发送失败：" + errText(eJoinR), "ERROR");
      }
      return;
    }
    if (!picked || !picked.id) {
      notify("没有读到选中的 token，右键请对着一个图片 token 再试", "WARNING");
      return;
    }
    var state = await initRead();
    var entry = null;
    for (var i = 0; i < state.entries.length; i++) {
      if (state.entries[i].tokenId === picked.id) { entry = state.entries[i]; break; }
    }
    if (!entry) {

      notify("「" + (picked.name || picked.id) + "」已经不在先攻里了", "WARNING");
      return;
    }
    var next = initRemove(state, picked.id);
    await initWrite(next);
    stepOk("移出先攻：" + entry.name);
  } catch (e) {
    stepFail("移出先攻", e);
  }
}

async function onInitMenuClick(context, hidden) {
  try {
    var role = await OBR.player.getRole();
    var picked = context && context.items && context.items[0] ? context.items[0] : null;
    if (!picked) {
      notify("没有读到选中的 token，右键请对着一个图片 token 再试", "WARNING");
      return;
    }
    /* v2.5.8（照 Full Suite）：玩家也能右键「加入先攻」→ 广播给 GM 代写；
     * 只允许自己的 token（GM 端会按 createdUserId 再校验一次）。隐形加入仍 GM 专属。 */
    if (role !== "GM") {
      if (hidden) {
        notify("「隐形加入先攻」只有城主能操作", "WARNING");
        return;
      }
      var fresh0 = null;
      try { fresh0 = (await OBR.scene.items.getItems([picked.id]))[0] || null; } catch (e0) { fresh0 = null; }
      var myId0 = "";
      try { myId0 = await OBR.player.getId(); } catch (eId) { myId0 = ""; }
      if (!myId0 || !fresh0 || fresh0.createdUserId !== myId0) {
        notify("只能把自己创建的 token 加入先攻；别人的 token 请让城主加", "WARNING");
        return;
      }
      var nowJoin = Date.now();
      if (initJoinLastAt && nowJoin - initJoinLastAt < 3000) {
        pageLog("info", "玩家加入先攻请求节流（3s 内重复点击）");
        return;
      }
      initJoinLastAt = nowJoin;
      /* v2.5.8（对齐 Full Suite）：先**尝试玩家直接写**。v2.5 起先攻就存在 token 元数据里
       * （Full Suite 同款），OBR 允许玩家写自己的 token 就直接成功；不允许（权限）再退回「请求城主代写」。 */
      try {
        var freshP = null;
        try { freshP = (await OBR.scene.items.getItems([picked.id]))[0] || null; } catch (eFP) { freshP = null; }
        var resP = await initAdd(freshP || picked, false);
        if (resP && resP.persisted) {
          initKnownTokens[String(picked.id)] = true;
          pageLog("info", "玩家直接加入先攻成功 item=" + picked.id);
          return;
        }
      } catch (eDirect) {
        pageLog("err", "玩家直接加入先攻失败，回退请求城主：" + errText(eDirect));
      }
      try {
        OBR.broadcast.sendMessage(CH_INIT_JOIN, { itemId: picked.id, at: nowJoin }, { destination: "ALL" });
        pageLog("info", "已向城主请求加入先攻 item=" + picked.id);
      } catch (eJoin) {
        notify("加入先攻的请求发送失败：" + errText(eJoin), "ERROR");
        return;
      }
      /* v2.5.8：6 秒没收到 GM 回执 → 明确提示（GM 未更新插件 / 不在线 / 写入失败）。 */
      if (initJoinTimer) clearTimeout(initJoinTimer);
      initJoinTimer = setTimeout(function () {
        initJoinTimer = null;
        notify("加入先攻：城主没有响应（GM 可能不在线或插件未更新到 2.5.8）", "WARNING");
      }, 6000);
      return;
    }

    /* v2.5.8：GM 点「加入先攻」时，token 已经在先攻里就明确提示 ——
     * 旧代码会静默更新同一条（条上没变化），看起来就是「点了没反应」。 */
    try {
      var st0 = await initRead();
      for (var ei = 0; ei < st0.entries.length; ei++) {
        if (st0.entries[ei].tokenId === picked.id) {
          notify("「" + (st0.entries[ei].name || picked.name || "这枚 token") + "」已经在先攻里了", "WARNING");
          return;
        }
      }
    } catch (eCheck) { /* 检查失败则继续走添加 */ }

    var fresh = null;
    try { fresh = (await OBR.scene.items.getItems([picked.id]))[0] || null; } catch (e) { fresh = null; }
    var res = await initAdd(fresh || picked, hidden);
    if (!res) {
      /* initAdd 内部已弹过具体原因（格式 / 上限）；这里再兜底一次，避免「点了没反应」。 */
      notify("加入先攻失败：没有写入（详情看控制台 [4enext] 日志）", "WARNING");
      return;
    }
    stepOk("加入先攻：" + res.entry.name + (hidden ? "（隐形）" : "") +
      "（先攻 " + Math.round(res.entry.init) + "）");

    if (!res.persisted) {
      /* token 元数据没写成功：先攻只落本机，别人看不到 —— 必须明确告诉用户。 */
      notify("先攻只写到了本机（token 元数据写不进去，可能没有权限）：其他人看不到这次加入", "WARNING");
      return;
    }
    /* v2.5.8：写回后再核对一次，防止「函数返回成功但实际没进列表」的静默失败。 */
    try {
      var verify = await initRead();
      var inList = false;
      for (var vi = 0; vi < verify.entries.length; vi++) if (verify.entries[vi].tokenId === picked.id) { inList = true; break; }
      if (!inList) notify("加入先攻没有生效：请再点一次，仍不行把控制台 [4enext] 日志发给作者", "WARNING");
    } catch (eVerify) { /* 忽略 */ }
    initKnownTokens[String(picked.id)] = true;

    if (!stripOpen) void openStripOrNotify("右键加入先攻");
  } catch (e) {
    stepFail("加入先攻", e);
  }
}

function initAdvance(state, dir) {
  var out = initNorm(JSON.parse(JSON.stringify(state || {})));
  if (!out.entries.length) {
    out.activeId = "";
    out.round = 1;
    return out;
  }
  var step = dir < 0 ? -1 : 1;
  var idx = -1;
  for (var i = 0; i < out.entries.length; i++) {
    if (out.entries[i].tokenId === out.activeId) { idx = i; break; }
  }
  if (idx < 0) idx = 0;
  var next = idx + step;
  if (next >= out.entries.length) {
    next = 0;
    if (out.surprise) out.surprise = false;
    else out.round = Math.max(1, out.round + 1);
  } else if (next < 0) {
    next = out.entries.length - 1;
    if (out.round > 1) out.round -= 1;
  }
  out.activeId = out.entries[next].tokenId;
  out.updatedAt = Date.now();
  return out;
}

var initBusy = false;

async function onInitRequest(ev) {
  var data = ev && ev.data !== undefined ? ev.data : ev;
  if (!data || data.op !== "end-turn") return;
  if (initBusy) {
    pageLog("info", "正在推进回合，忽略重复的结束回合请求");
    return;
  }
  initBusy = true;
  try {
    var role = await OBR.player.getRole();
    if (role !== "GM") return;
    var state = await initRead();
    if (state.phase !== "combat") {
      notify("现在不在战斗回合里，结束回合请求已忽略", "WARNING");
      return;
    }
    var active = null;
    for (var i = 0; i < state.entries.length; i++) {
      if (state.entries[i].tokenId === state.activeId) { active = state.entries[i]; break; }
    }
    if (!active) return;

    if (!data.activeId || data.activeId !== state.activeId) {
      notify("回合已经变了，结束回合请求已忽略", "WARNING");
      return;
    }

    var owner = active.ownerId;
    try {
      var items = await OBR.scene.items.getItems([active.tokenId]);
      var live = items && items[0] ? String(items[0].createdUserId || "") : "";
      if (live) owner = live;
    } catch (e2) {  }
    if (!data.playerId || owner !== data.playerId) {
      notify("只能结束自己的回合", "WARNING");
      return;
    }
    var next = initAdvance(state, 1);
    await initWrite(next);

  } catch (e) {
    pageLog("err", "处理结束回合请求失败：" + errText(e));
  } finally {

    initBusy = false;
  }
}
