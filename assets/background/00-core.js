/* 4eNEXT to owlbear · background 分段：常量 / 房间数据预算（由 dev/build-background.mjs 按文件名顺序拼接；不要直接加载本段） */
/* 4eNEXT to owlbear · 后台逻辑（单文件「经典脚本」，没有 import / export）
 * ---------------------------------------------------------------------------
 * 本文件不直接被浏览器加载：dev/build-background.mjs 把它和 vendor/obr-sdk.js
 * （去掉末尾 export{}）拼成 assets/background.bundle.js，background.html 只加载那一个
 * <script src>。外层作用域已经提供了 OBR（SDK 的 default export）。
 *
 * 窗口（各自一个 popover id，可同时打开；尺寸都是常量，见 WINS / *_W / *_H）：
 *   /info 速览 · /panel 角色卡 · /initiative-window 先攻列表 · /initiative-strip 先攻条
 *   /dice-window 骰子 · /dice-history-window 记录 · /hp-edit 血条编辑 · /settings-window 设置
 * 入口：工具栏 ×3（角色卡 / 先攻 / 传送门）+ manifest action 骰子按钮、右下设置按钮、右键 IMAGE token（含速览）
 *   （绑定角色卡 / 加入 · 移出先攻 / 添加 · 移除血条组件 / 编辑血条）。
 *
 * 房间数据（键前缀 com.4enext-owlbear/，宿主硬上限 16 KB）：
 *   · 一律经 roomWriteGuarded() 写：先按预算（14 KB）算体积，超了**不写** + ERROR 通知；
 *   · 角色卡写不下就降级本机（localStorage["4enext/cards-local"]），写入前同样查单卡 2 KB；
 *   · 键：cards（精简卡）/ initiative（≤40 条）/ rolls（≤20 条）/ 其余都是小设置。
 *
 * 几条不能改的约定（改了会破真机）：
 *   · manifest 不加 action；只改 owlbear-plugin/ 下的文件，不自造构建步骤；
 *   · 先攻条只用 popover（hidePaper + disableClickAway）；modal + disablePointerEvents
 *     会把整条交互打穿，永远不要再走那条路；
 *   · 透明靠页面 inline !important + <meta name="darkreader-lock">（照抄 FullPeople/obr-suite，
 *     类名 / 样式表 !important 压不住后加载样式表与暗色扩展）；
 *   · 频道名 / 本机键名 / 数据键名不改（旧存档不丢），与 assets/common.js 逐字一致；
 *   · 写入失败一律看得见（ERROR / WARNING），成功不弹通知（v1.7.8 起的口径）。
 *
 * 版本史见 CHANGELOG.md；常数在哪调、怎么重建 bundle 见 docs/NOTES.md。
 * ------------------------------------------------------------------------- */

var NS = "com.4enext-owlbear";
var KEY_CARDS = NS + "/cards";
/* v1.8.0：卡片也可以存在**当前场景的隐藏 item** 里（房间数据 16 KB 装不下时的全桌共享兜底）。
 * 与 assets/cards-scene.js 的 CARD_ITEM_KEY 必须一字不差（dev/check.mjs 会对比）。
 * item.metadata[KEY_CARD_ITEM] = { v: 1, card: { id, name, level, char, importedAt, exportedAt, updatedAt } } */
var KEY_CARD_ITEM = NS + "/card";
var KEY_BIND = NS + "/cardId";
var ID_BUTTON = NS + "/button";
var ID_INFO = NS + "/info";
var ID_PANEL = NS + "/panel";
var ID_BIND = NS + "/bind";

var ID_INIT_WIN = NS + "/initiative-window";
var ID_DICE_WIN = NS + "/dice-window";

var ID_DICE_HIST = NS + "/dice-history-window";

var ID_HP_EDIT = NS + "/hp-edit";

var ID_SETTINGS_WIN = NS + "/settings-window";
var ID_MARKS = NS + "/marks-window";
var ID_MARKS_PICKER = NS + "/marks-picker";

var ID_STRIP = NS + "/initiative-strip";
var TOOL_ID = NS + "/panel-tool";
var TOOL_INIT_ID = NS + "/initiative-tool";
var TOOL_DICE_ID = NS + "/dice-tool";

var TOOL_GLANCE_ID = NS + "/glance-tool";
var TOOL_SETTINGS_ID = NS + "/settings-tool";
var CH_HELLO = NS + "/diag-hello";
var CH_PING = NS + "/diag-ping";
var CH_PONG = NS + "/diag-pong";
var PLUGIN_VERSION = "3.0.0";
var localStorageQuotaWarned = false;
function safeLocalSet(key, value) {
  try { localStorage.setItem(key, value); return true; } catch (e) {
    try {
      if (!localStorageQuotaWarned) {
        localStorageQuotaWarned = true;
        notify("本机存储已满，已改用临时内存（刷新后可能丢失）", "WARNING");
      }
    } catch (e2) { /* 忽略 */ }
    console.error("[4enext] localStorage 写入失败", e);
    return false;
  }
}

var KEY_HP = NS + "/hp";

var KEY_HPBAR = NS + "/hp-bar/enabled";

var KEY_PLAYER_THRESHOLD = NS + "/settings.playerThreshold";

var ROOM_MAX_BYTES = 14 * 1024;
var ROOM_WRITE_LIMIT = 15500;
var ROOM_HARD_BYTES = 16 * 1024;
var ROOM_FULL_MESSAGE = "房间数据已满（16KB）：请减少导入的角色卡，或清理骰子历史";

var LS_CARDS = "4enext/cards-local";

/* ---- 0. 房间数据体积预算（超 14 KB 不写 → 降级本机 + ERROR） ---- */
function roomByteLen(str) {
  try {
    if (typeof TextEncoder === "function") return new TextEncoder().encode(String(str)).length;
    return unescape(encodeURIComponent(String(str))).length;
  } catch (e) { return String(str).length; }
}
function roomAuditStats(meta, patch) {
  var box = {};
  try {
    if (meta && typeof meta === "object") for (var k in meta) if (Object.prototype.hasOwnProperty.call(meta, k)) box[k] = meta[k];
    if (patch && typeof patch === "object") for (var k2 in patch) if (Object.prototype.hasOwnProperty.call(patch, k2)) box[k2] = patch[k2];
  } catch (e) { /* 忽略 */ }
  var total = roomByteLen(JSON.stringify(box));
  var ours = 0, other = 0, rows = [];
  for (var key in box) {
    if (!Object.prototype.hasOwnProperty.call(box, key)) continue;
    var n = roomByteLen(JSON.stringify(box[key]));
    if (key.indexOf(NS) === 0) ours += n; else other += n;
    rows.push({ key: key, bytes: n });
  }
  rows.sort(function (x, y) { return y.bytes - x.bytes; });
  var top = rows.slice(0, 5).map(function (r) { return r.key + ":" + r.bytes; }).join(",");
  return { total: total, ours: ours, other: other, top: top, rows: rows };
}
function roomAuditLog(meta, patch) {
  try {
    var st = roomAuditStats(meta || {}, patch || {});
    pageLog("info", "room meta total=" + (st.total / 1024).toFixed(1) + "KB ours=" + (st.ours / 1024).toFixed(1) +
      "KB other=" + (st.other / 1024).toFixed(1) + "KB top=" + st.top);
    return st;
  } catch (e) { return null; }
}
function roomBytesOf(meta, patch) {
  var box = {};
  try {
    if (meta && typeof meta === "object") for (var k in meta) if (Object.prototype.hasOwnProperty.call(meta, k)) box[k] = meta[k];
    if (patch && typeof patch === "object") for (var k2 in patch) if (Object.prototype.hasOwnProperty.call(patch, k2)) box[k2] = patch[k2];
    return roomByteLen(JSON.stringify(box));
  } catch (e) { return 0; }
}

async function sceneMetaGet() {
  try { return (await OBR.scene.getMetadata()) || {}; } catch (e) { return {}; }
}
function roomQuotaError(e) {
  return /quota|too large|exceed.{0,30}(size|limit)|metadata.{0,30}(size|limit)|16\s*k/i.test(errText(e));
}
/** v2.5.8：整包字节超 15500 或房间 quota 报错 → 写场景 metadata；场景也失败 → 本机兜底（由调用方做）。 */
async function roomWriteGuarded(key, value) {
  var meta = {};
  try { meta = (await OBR.room.getMetadata()) || {}; } catch (e) { meta = {}; }
  var next = {};
  try {
    for (var k in meta) if (Object.prototype.hasOwnProperty.call(meta, k)) next[k] = meta[k];
    next[key] = value;
  } catch (eNext) { next = {}; next[key] = value; }
  var bytes = 0;
  try { bytes = new TextEncoder().encode(JSON.stringify(next)).length; } catch (eEnc) { bytes = roomByteLen(JSON.stringify(next)); }
  var st = roomAuditStats(next, {});
  var store = "room";
  var res = { ok: false, reason: "", bytes: bytes, limit: ROOM_WRITE_LIMIT, ours: st.ours, other: st.other, top: st.top, store: "" };
  if (bytes <= ROOM_WRITE_LIMIT) {
    try {
      await OBR.room.setMetadata({ [key]: value });
      res.ok = true; res.store = "room";
      pageLog("info", "room bytes total=" + bytes + " key=" + key + " → room");
      return res;
    } catch (eRoom) {
      if (!roomQuotaError(eRoom)) {
        res.reason = "error"; res.error = eRoom;
        pageLog("err", "room bytes total=" + bytes + " key=" + key + " → room 写入失败：" + errText(eRoom));
        return res;
      }
      pageLog("info", "room bytes total=" + bytes + " key=" + key + " → room 超限，回退 scene");
    }
  } else {
    pageLog("info", "room bytes total=" + bytes + " key=" + key + " → scene（≥" + ROOM_WRITE_LIMIT + "）");
  }
  store = "scene";
  try {
    await OBR.scene.setMetadata({ [key]: value });
    res.ok = true; res.store = "scene"; res.reason = "";
    pageLog("info", "room bytes total=" + bytes + " key=" + key + " → scene");
    return res;
  } catch (eScene) {
    res.reason = "full"; res.error = eScene; res.store = "local";
    pageLog("err", "room bytes total=" + bytes + " key=" + key + " → local（scene 也失败：" + errText(eScene) + "）");
    return res;
  }
}

function localCardsFallback() {
  try {
    var raw = localStorage.getItem(LS_CARDS);
    if (!raw) return null;
    var box = JSON.parse(raw);
    if (box && Array.isArray(box.cards) && box.cards.length) {
      return { cards: box.cards, updatedAt: typeof box.updatedAt === "number" ? box.updatedAt : 0 };
    }
  } catch (e) {  }
  return null;
}

/* v1.8.0 真机几何：四防从 30s 缩到 22s、贴角内缩从 4s 加到 8s，
 * 让「盾/圆 + 描边」整枚都落在 token 包围盒内（旧值会探出 token 外）。 */
var SHIELD_DIAMETER = 22;
var DEF_CIRCLE_DIAMETER = 22;

var DEF_CIRCLE_SEGMENTS = 24;

var SHIELD_INSET = 8;

var DEF_GAP = 6;

var DEF_AC_FILL_OPACITY = 0.18;
var DEF_AC_STROKE_OPACITY = 0.85;
var DEF_FILL_OPACITY = 0.9;
var DEF_STROKE_OPACITY = 0.45;

/* v1.8.0：环厚 10s → 7s（旧值太厚像黑盘子）、底环不透明度 0.55 → 0.35。 */
var HP_RING_THICK = 7;
var HP_RING_INSET = 2;
var HP_RING_SEGMENTS = 48;
var HP_RING_BG_OPACITY = 0.35;
var PLAYER_THRESHOLD_DEFAULT = 25;


var COLOR_HP_FILL = "#a52424";
/* 4E「血怒（bloodied）」：HP ≤ 上限一半时血量环换成这个更暗的红（只改颜色语义，不动数据）。 */
var COLOR_HP_BLOODIED = "#7f1416";

var COLOR_RING_BG = "#0b0f14";
var DEF_KEYS = ["ac", "fort", "reflex", "will"];

var DEF_ROW = ["fort", "reflex", "will", "ac"];

var DEF_CORNER = {
  fort: "left-top",
  reflex: "right-top",
  will: "left-bottom",
  ac: "right-bottom"
};

var DEF_DROP = ["will", "reflex", "fort"];

var DEF_COLORS = { ac: "#ffffff", fort: "#e3b341", reflex: "#56d364", will: "#a371f7" };

var BAR_Z = {
  "ring-bg": 9500,
  "ring-fill": 9800,
  "bar-bg": 9500,
  "bar-fill": 9800,
  "def": 15000,
  "def-text": 16000,
  "ac-shield": 15000,
  "ac-text": 16000,
  "shield": 15000,
  "shield-text": 16000,
  "bar-text": 30000
};

/* v2.5（先攻 per-token 存储，照 Full Suite）：
 *   token.metadata[KEY_INIT] = { v:2, d20, bonus, init, tb, hidden, ownerId, updatedAt }  ← 一条先攻条目
 *   scene.metadata[KEY_COMBAT] = { v:1, phase, round, surprise, activeId, updatedAt, migratedAt? } ← 战斗态
 *   KEY_INITIATIVE = v1.3 ~ v2.4 的旧整份名单（房间或场景），只读迁移，迁完清空。
 *   KEY_IN_INIT = v1.7.3 的右键菜单镜像旗标；v2.5 起菜单直接按 token metadata 的 v:2 判断，**不再写**。 */
var KEY_INIT = NS + "/init";
var INIT_META_V = 2;
var KEY_COMBAT = NS + "/combat";
var COMBAT_META_V = 1;
var KEY_INIT_BONUS = NS + "/init-bonus";
var KEY_MARKS = NS + "/marks";
var KEY_MARK_ITEM = NS + "/mark";
var LS_INIT_BACKUP_PREFIX = "4enext/init-backup/";

var INIT_MENU_ADD = NS + "/init-add";
var INIT_MENU_ADD_HIDDEN = NS + "/init-add-hidden";
var INIT_MENU_REMOVE = NS + "/init-remove";
var KEY_INITIATIVE = NS + "/initiative";
var CH_INIT_REQUEST = NS + "/init-request";
/* v2.5.8：玩家右键「加入先攻」→ 请求 GM 代写（房间数据只有 GM 能写）。 */
var CH_INIT_JOIN = NS + "/init-join";
var CH_INIT_JOIN_ACK = NS + "/init-join-ack";
var initJoinLastAt = 0;
var initJoinTimer = null;

var BUTTON_SIZE = 64;
var RIGHT_OFFSET = 12;
var BOTTOM_OFFSET = 92;

/* v2.5.8：紧凑模式 400；右键「速览」的完整模式仍用老的 660，不能挤成一条。 */
var INFO_W_COMPACT = 460; /* v2.5.8：左右各放宽 30，保证所有行单行且左右对齐 */
var INFO_W_FULL = 660;
var INFO_W = 460; /* 兼容旧引用；完整模式用 INFO_W_FULL */
var INFO_H = 700;
var INFO_MIN_W = 360;

var INFO_TOKEN_GAP = 8;
var INFO_VIEW_MARGIN = 16;
var INFO_DRAG_IDLE_MS = 1500;
var INFO_POS_MAX = 40;
var INFO_POS_KEY = "4enext/info-pos";
var CH_INFO_DRAG = NS + "/info-drag";
var CH_INFO_SIZE = NS + "/info-size";
var CH_DICE_ROLL = NS + "/dice-roll";
var CH_DICE_CLEAR = NS + "/dice-clear";
var diceFxOpen = {}; /* rollId -> { id, timer } —— v2.5.8 照 Full Suite：不再排队/计数，每投直接开一个唯一 modal */
var diceFxSeen = {};
var DICE_ROLL_MIN_MS = 800;
var DICE_ROLL_MAX_BYTES = 6144;
var DICE_ROLL_MAX_DICE = 40;
var diceRollLastBy = {};
var DICE_MSG_TOO_FAST = "投掷太快了，请稍等片刻（每 0.8 秒只能投一次）";
var DICE_MSG_TOO_MANY = "骰子太多：一次最多 40 颗，请减少后再投";
var DICE_MSG_TOO_BIG = "本次投掷内容太大（超过 6KB），请减少骰子或缩短备注";
function diceRollRejectReason(d) {
  if (!d || typeof d !== "object") return "invalid";
  if (Array.isArray(d.dice) && d.dice.length > DICE_ROLL_MAX_DICE) return "too-many";
  try { if (JSON.stringify(d).length > DICE_ROLL_MAX_BYTES) return "too-big"; } catch (e) { return "invalid"; }
  if (typeof d.data === "string" && d.data.length > DICE_ROLL_MAX_BYTES) return "too-big";
  return "";
}
function diceRollSenderLocal(ev, d) {
  try {
    var my = OBR.player && typeof OBR.player.getId === "function" ? null : null;
    if (ev && ev.playerId && my) return ev.playerId === my;
    return false;
  } catch (e) { return false; }
}
async function isLocalRollSender(ev, d) {
  try {
    var my = await OBR.player.getId();
    if (ev && ev.playerId) return ev.playerId === my;
    return !!(d && d.rollerId && d.rollerId === my);
  } catch (e) { return false; }
}
function diceRollValid(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return false;
  if (typeof d.id !== "string" || !d.id || d.id.length > 120) return false;
  if (typeof d.rollerId !== "string" || d.rollerId.length > 120) return false;
  if (!Array.isArray(d.dice) || d.dice.length < 1 || d.dice.length > DICE_ROLL_MAX_DICE) return false;
  for (var i = 0; i < d.dice.length; i++) {
    var one = d.dice[i];
    if (!one || typeof one.type !== "string" || !/^d\d{1,4}$/i.test(one.type)) return false;
    if (typeof one.value !== "number" || !isFinite(one.value)) return false;
    var sides = parseInt(one.type.slice(1), 10);
    if (!(sides >= 2 && sides <= 1000)) return false;
    if (one.value < 1 || one.value > sides) return false;
  }
  if (typeof d.total !== "number" || !isFinite(d.total)) return false;
  if (d.modifier != null && (typeof d.modifier !== "number" || !isFinite(d.modifier))) return false;
  if (d.anchor != null && (typeof d.anchor !== "object" || !isFinite(d.anchor.x) || !isFinite(d.anchor.y))) return false;
  if (typeof d.data === "string" && d.data.length > DICE_ROLL_MAX_BYTES) return false;
  try { if (JSON.stringify(d).length > DICE_ROLL_MAX_BYTES) return false; } catch (e) { return false; }
  return true;
}

var WIN_MARGIN = 16;
var WIN_DRAG_IDLE_MS = 1500;
var WIN_POS_KEY = "4enext/win-pos";
var CH_WIN_DRAG = NS + "/win-drag";

var CH_DICE_HIST_CMD = NS + "/dice-hist-cmd";
var CH_DICE_HIST_STATE = NS + "/dice-hist-state";

var CH_HP_EDIT_TARGET = NS + "/hp-edit-target";
var CH_HP_EDIT_READY = NS + "/hp-edit-ready";
var CH_HP_EDIT_SAVED = NS + "/hp-edit-saved";
/* v2.5.8：页面切换/载入完成回 ack（单窗换目标确认；600ms 无 ack 兜底重开一次）。 */
var CH_HP_EDIT_ACK = NS + "/hp-edit-ack";
/* v2.5.8：血条编辑窗「重绘」按钮 → 后台强制重算这张 token 的血条环 / 四防盾 / 资源徽记。 */
var CH_HP_REPAINT = NS + "/hp-repaint";
var CH_HPEDIT_LOG = NS + "/hpedit-log";
/* v1.8.9：信息窗单次挂载 —— 目标租约（换 token 只广播 target，不重开 popover）+ ready 握手。 */
var CH_INFO_TARGET = NS + "/info-target";
var CH_INFO_READY = NS + "/info-ready";
/* v1.9.0：页面刷新成功 ack —— 700ms 没收到就兜底关闭重开一次（极端情况下内容也能换过去）。 */
var CH_INFO_ACK = NS + "/info-ack";

var HPE_W = 420;
var HPE_H = 126;

var STRIP_COLLAPSED_W = 120;
var STRIP_COLLAPSED_H = 40;
var STRIP_EXPANDED_W = 720;
var STRIP_MIN_EXPANDED_W = 410;

var STRIP_H_IDLE = 170;
var STRIP_H_PREPARING = 180;
var STRIP_H_COMBAT = 200;
var STRIP_TOP_OFFSET = 45;
var STRIP_SIDE_MARGIN = 16;
var STRIP_POS_KEY = "4enext/strip-pos";

var STRIP_AUTOSTART_KEY = "4enext/strip-autostart";
var STRIP_CLOSED_KEY = "4enext/strip-closed-this-session";
/* v1.9.2：骰子记录窗口默认进入房间自动打开（可在设置关掉；本次会话 ✕ 后不再自动开）。 */
var DICE_HIST_AUTOSTART_KEY = "4enext/dice-hist-autostart";
var DICE_HIST_CLOSED_KEY = "4enext/dice-hist-closed";
var DICE_AUTOSTART_KEY = "4enext/dice-autostart";
var DICE_CLOSED_KEY = "4enext/dice-closed-this-session";

var STRIP_COLLAPSED_KEY = "4enext/strip-collapsed";
var CH_STRIP_DRAG = NS + "/strip-drag";
var CH_STRIP_CMD = NS + "/strip-cmd";

var CH_WIN_CLOSE = NS + "/win-close";
var CH_WIN_RESIZE = NS + "/win-resize";
var WIN_SIZE_PREFIX = "4enext/win-size/";
/* v3.0：状态挂载 / 诊断（与 assets/common.js 逐字一致）。 */
var CH_OPEN_MARKS = NS + "/open-marks";
var CH_MARKS_CHANGED = NS + "/marks-changed";
var CH_DIAG_GET = NS + "/diag-get";
var CH_DIAG_DATA = NS + "/diag-data";
var CH_ROOM_CLEANED = NS + "/room-cleaned";
/* v1.8.2：先攻条点卡片时页面先广播这个频道，后台 1.5s 内不自动弹速览（与 common.js 逐字一致）。 */
var CH_GLANCE_SUPPRESS = NS + "/glance-suppress";

var CH_ROLL = NS + "/roll";
var CH_ROLL_CLEAR = NS + "/roll-clear";
var CH_ROLL_SAVED = NS + "/roll-saved";
var KEY_ROLLS = NS + "/rolls";
var ROLL_MAX_ROWS = 100; /* v2.5.8：对齐 Full Suite DICE_HISTORY_LIMIT=100 */
var ROLL_MAX_DICE = 30;
var ROLL_LABEL_MAX = 40;
var ROLL_EXPR_MAX = 200;
var ROLL_ROOM_BYTES = 12000;
var ROLL_COLOR_DEFAULT = "#5dade2";

var BASE = (function () {
  try {
    var u = new URL("./", location.href);
    if (/^(https?:|file:)$/.test(u.protocol)) return u.href;
  } catch (e) {  }
  try { return new URL("./", document.baseURI).href; } catch (e) {  }
  return "https://yzzj66.github.io/4e-obr-cards/";
})();

function pageUrl(name) { return BASE + name; }

var ICON_URL = pageUrl("icon.svg");
var TOOL_DICE_ICON_URL = pageUrl("icon-tool-dice.svg");
var TOOL_ICON_URL = pageUrl("icon-tool.svg");

var TOOL_INIT_ICON_URL = pageUrl("icon-tool-initiative.svg");

var TOOL_GLANCE_ICON_URL = pageUrl("icon-tool-glance.svg");
var TOOL_SETTINGS_ICON_URL = pageUrl("icon-tool-settings.svg");
var URL_PANEL = pageUrl("panel.html");
var URL_INFO = pageUrl("info.html");

var URL_INITIATIVE = pageUrl("initiative.html");
var URL_DICE = pageUrl("dice.html");
var URL_EFFECT = pageUrl("effect.html");

var URL_DICE_HIST = pageUrl("dice-history.html");

var URL_HP_EDIT = pageUrl("hp-edit.html");

var URL_SETTINGS = pageUrl("settings.html");
var URL_BIND = pageUrl("bind.html");
var URL_BUTTON = pageUrl("button.html");
var URL_MARKS = pageUrl("marks.html");
var URL_MARKS_PICKER = pageUrl("marks-picker.html");

/* v2.5.8：传送门（核心）。 */
var KEY_PORTAL = NS + "/portal";
var TOOL_PORTAL_ID = NS + "/portal-tool";
var TOOL_PORTAL_MODE_ID = NS + "/portal-mode";
var TOOL_PORTAL_PAIR_MODE_ID = NS + "/portal-pair-mode";
var ID_PORTAL_EDIT = NS + "/portal-edit";
var ID_PORTAL_DEST = NS + "/portal-dest";
var CH_OPEN_SETTINGS = NS + "/open-settings";
var CH_PORTAL_SAVE = NS + "/portal-save";
var CH_PORTAL_EDIT_CLOSE = NS + "/portal-edit-close";
var CH_PORTAL_TELEPORT = NS + "/portal-teleport";
var URL_PORTAL_EDIT = pageUrl("portal-edit.html");
var URL_PORTAL_DEST = pageUrl("portal-dest.html");
var PORTAL_ICON_URL = pageUrl("assets/portal.png") + "?v=" + PLUGIN_VERSION;
var TOOL_PORTAL_ICON_URL = pageUrl("assets/portal.svg");
var PORTAL_MIN_RADIUS = 16;
var PORTAL_WALL_PADDING = 8;
var PORTAL_SUPPRESS_MS = 700;
var PORTAL_EDIT_W = 360;
var PORTAL_EDIT_H = 430;
var PORTAL_DEST_W = 360;
var PORTAL_DEST_H = 380;
var PORTAL_PREVIEW_TAG = NS + "/portal-preview";
var PORTAL_GHOST_TAG = NS + "/portal-ghost";
var PORTAL_PAIR_TAG = NS + "/portal-pair-preview";
