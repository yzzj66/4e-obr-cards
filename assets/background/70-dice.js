/* 4eNEXT to owlbear · background 分段：骰子历史迁移 / 清理（由 dev/build-background.mjs 按文件名顺序拼接；不要直接加载本段） */
/* ---- 9. 骰子落库：归一化 / 幂等合并 / 上限 20 条 / 落到本机 ---- */
function rollSides(type) {
  var m = /^d(\d+)$/i.exec(String(type == null ? "" : type).trim());
  if (!m) return 0;
  var n = parseInt(m[1], 10);
  return n > 0 ? n : 0;
}
function rollInt(v, lo, hi, d) {
  var n = typeof v === "number" && isFinite(v) ? Math.round(v) : d;
  return Math.max(lo, Math.min(hi, n));
}
function rollColor(v) {
  var s = String(v == null ? "" : v).trim();
  return /^#[0-9a-f]{3,8}$/i.test(s) ? s : ROLL_COLOR_DEFAULT;
}
function rollText(v, n) {
  var s = v == null ? "" : String(v);
  return s.length > n ? s.slice(0, n) : s;
}
function rollTs(v) {
  var n = typeof v === "number" && isFinite(v) ? Math.round(v) : Date.now();
  return n > 0 ? n : Date.now();
}
function rollDieNorm(raw) {
  if (!raw || typeof raw !== "object") return null;
  var sides = rollSides(String(raw.type || "d20").toLowerCase());
  if (!sides) return null;
  var out = { type: "d" + sides, value: rollInt(raw.value, 1, sides, 1) };
  if (raw.loser) out.loser = true;
  if (raw.subtract) out.subtract = true;
  if (typeof raw.originalValue === "number" && isFinite(raw.originalValue)) out.originalValue = Math.round(raw.originalValue);
  if (typeof raw.burstParent === "number" && isFinite(raw.burstParent)) out.burstParent = Math.max(0, Math.round(raw.burstParent));
  return out;
}

function rollNorm(raw) {
  if (!raw || typeof raw !== "object") return null;
  var rollId = rollText(raw.rollId == null ? "" : String(raw.rollId).trim(), 80);
  if (!rollId) return null;
  var dice = [];
  if (Array.isArray(raw.dice) && raw.dice.length) {
    for (var i = 0; i < raw.dice.length; i++) {
      var d = rollDieNorm(raw.dice[i]);
      if (d) dice.push(d);
    }
  } else if (Array.isArray(raw.rolls)) {
    for (var j = 0; j < raw.rolls.length; j++) {
      var one = rollDieNorm({ type: "d20", value: raw.rolls[j] });
      if (one) dice.push(one);
    }
  } else if (typeof raw.value === "number") {
    var solo = rollDieNorm({ type: "d20", value: raw.value });
    if (solo) dice.push(solo);
  }
  var truncated = false;
  if (dice.length > ROLL_MAX_DICE) {
    dice = dice.slice(0, ROLL_MAX_DICE);
    truncated = true;
  }
  var rowStarts = [];
  if (Array.isArray(raw.rowStarts)) {
    for (var k = 0; k < raw.rowStarts.length && rowStarts.length < 20; k++) {
      var n = raw.rowStarts[k];
      if (typeof n === "number" && isFinite(n) && n >= 0) rowStarts.push(Math.round(n));
    }
  }

  var modifier = typeof raw.modifier === "number" && isFinite(raw.modifier) ? Math.round(raw.modifier) : 0;
  var base = 0;
  for (var q = 0; q < dice.length; q++) {
    if (dice[q].loser) continue;
    base += dice[q].subtract ? -Math.abs(dice[q].value) : dice[q].value;
  }

  var rows = rowStarts.length > 1 ? rowStarts.length : 1;
  var out = {
    v: 1,
    rollId: rollId,
    ts: rollTs(raw.ts),
    rollerId: rollText(raw.rollerId, 80),
    rollerName: rollText(raw.rollerName, 40) || "某人",
    rollerColor: rollColor(raw.rollerColor),
    label: rollText(raw.label, ROLL_LABEL_MAX),
    expression: rollText(raw.expression, ROLL_EXPR_MAX),
    mode: rollText(raw.mode || "free", 16),
    dice: dice,
    modifier: modifier,
    total: base + modifier * rows,
    crit: !!raw.crit
  };
  if (rowStarts.length > 1) out.rowStarts = rowStarts;
  if (truncated) out.truncated = true;
  if (raw.critDegraded) out.critDegraded = true;
  if (raw.itemId) out.itemId = rollText(raw.itemId, 80);
  return out;
}

function rollMerge(rows, incoming) {
  var list = Array.isArray(rows) ? rows.slice() : [];
  var row = rollNorm(incoming);
  if (!row) return list.slice(0, ROLL_MAX_ROWS);
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].rollId === row.rollId) return list.slice(0, ROLL_MAX_ROWS);
  }
  list.push(row);
  list.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
  return list.slice(0, ROLL_MAX_ROWS);
}
async function rollReadBox() {
  try {
    var meta = await OBR.room.getMetadata();
    return meta ? meta[KEY_ROLLS] || null : null;
  } catch (e) {
    return null;
  }
}
function rollRowsOf(box) {
  var src = Array.isArray(box) ? box : box && Array.isArray(box.rows) ? box.rows : [];
  var out = [];
  var seen = {};
  for (var i = 0; i < src.length && out.length < ROLL_MAX_ROWS; i++) {
    var row = rollNorm(src[i]);
    if (!row || seen[row.rollId]) continue;
    seen[row.rollId] = true;
    out.push(row);
  }
  out.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
  return out.slice(0, ROLL_MAX_ROWS);
}

/* v1.9.2：骰子历史改**本机 + 广播**，不再写房间数据。后台只保留两件收尾：
 *   ① GM 首次启动把房间残留 KEY_ROLLS 迁进本机并清空房间键（只减不增，不需预算检查）；
 *   ② 清空请求时 GM 顺带清房间残留（本机记录由各端页面自己清）。
 * 本机键 = 4enext/dice-history/<roomId>，结构 { v:1, rows:[...] }，与 dice-history 页面共用。 */
var LS_DICE_HISTORY_PREFIX = "4enext/dice-history/";

function diceHistRoomId() {
  try {
    if (OBR.room && typeof OBR.room.id === "string" && OBR.room.id) return OBR.room.id;
  } catch (e) {  }
  return "default";
}
function diceHistKey() { return LS_DICE_HISTORY_PREFIX + diceHistRoomId(); }
function diceHistRead() {
  try {
    var raw = localStorage.getItem(diceHistKey());
    if (!raw) return [];
    var box = JSON.parse(raw);
    var src = Array.isArray(box) ? box : box && Array.isArray(box.rows) ? box.rows : [];
    var out = [];
    var seen = {};
    for (var i = 0; i < src.length; i++) {
      var row = rollNorm(src[i]);
      if (!row || seen[row.rollId]) continue;
      seen[row.rollId] = true;
      out.push(row);
    }
    out.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    return out.slice(0, ROLL_MAX_ROWS);
  } catch (e) { return []; }
}
function diceHistWrite(rows) {
  try { safeLocalSet(diceHistKey(), JSON.stringify({ v: 1, rows: (rows || []).slice(0, ROLL_MAX_ROWS) })); }
  catch (e) { /* 本机也存不下就算了 */ }
}

async function rollRole() {
  try { return await OBR.player.getRole(); } catch (e) { return ""; }
}

async function migrateRollsFromRoom() {
  try {
    if ((await rollRole()) !== "GM") return;
    var box = await rollReadBox();
    var oldRows = rollRowsOf(box);
    if (!oldRows.length) return;
    var merged = diceHistRead();
    for (var i = 0; i < oldRows.length; i++) merged = rollMerge(merged, oldRows[i]);
    diceHistWrite(merged);
    var seq = box && typeof box.seq === "number" && isFinite(box.seq) ? Math.round(box.seq) : 0;
    try {
      await OBR.room.setMetadata({ [KEY_ROLLS]: { v: 1, updatedAt: Date.now(), seq: seq + 1, rows: [] } });
    } catch (e) {
      pageLog("err", "清空房间骰子残留失败：" + errText(e));
    }
    pageLog("info", "骰子历史已迁移到本机：" + oldRows.length + " 条（房间数据已清空，不再占 16KB 预算）");
  } catch (e2) {
    pageLog("err", "迁移房间骰子历史失败：" + errText(e2));
  }
}

async function onRollClear() {
  if ((await rollRole()) !== "GM") return;
  try {
    var box = await rollReadBox();
    var oldRows = rollRowsOf(box);
    if (!oldRows.length) return;
    var seq = box && typeof box.seq === "number" && isFinite(box.seq) ? Math.round(box.seq) : 0;
    await OBR.room.setMetadata({ [KEY_ROLLS]: { v: 1, updatedAt: Date.now(), seq: seq + 1, rows: [] } });
    pageLog("info", "房间里的旧骰子记录已清空（本机记录由各端自己清）");
  } catch (e) {
    pageLog("err", "清空房间骰子残留失败：" + errText(e));
  }
}
