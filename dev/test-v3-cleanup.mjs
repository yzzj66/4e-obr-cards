// 3.0 B6：旧房间残留检测 / 备份 / 安全清理（common.js，假 OBR）。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let fail = 0;
const ok = (s) => console.log("  ok   " + s);
const bad = (s) => { fail++; console.log("  FAIL " + s); };
const clone = (v) => JSON.parse(JSON.stringify(v));

const store = {};
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; }
};

let role = "GM";
let roomMeta = {};
let sceneMeta = {};
const notes = [];
const broadcasts = [];
const OBR = {
  isAvailable: true,
  notification: { show(msg, variant) { notes.push({ msg, variant }); return Promise.resolve("id"); }, close() {} },
  player: { getRole: async () => role, getId: async () => "me" },
  room: {
    id: "room-v3",
    getMetadata: async () => clone(roomMeta),
    setMetadata: async (patch) => { for (const k of Object.keys(patch)) roomMeta[k] = clone(patch[k]); }
  },
  scene: {
    getMetadata: async () => clone(sceneMeta),
    setMetadata: async (patch) => { for (const k of Object.keys(patch)) sceneMeta[k] = clone(patch[k]); },
    items: { getItems: async () => [] }
  },
  broadcast: {
    sendMessage: async (channel, data, opts) => { broadcasts.push({ channel, data, opts }); },
    onMessage: () => () => {}
  }
};
globalThis.__OBR__ = OBR;

const tmp = path.join(os.tmpdir(), "4enext-v3-cleanup-test");
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(path.join(tmp, "assets"), { recursive: true });
fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ type: "module" }), "utf8");
fs.writeFileSync(path.join(tmp, "obr-stub.mjs"), "export default globalThis.__OBR__;\n", "utf8");
for (const f of ["common.js", "cards-core.js", "cards-scene.js"]) {
  let s = fs.readFileSync(path.join(ROOT, "assets", f), "utf8");
  s = s.replaceAll("../vendor/obr-sdk.js", "../obr-stub.mjs");
  fs.writeFileSync(path.join(tmp, "assets", f), s, "utf8");
}
const C = await import(pathToFileURL(path.join(tmp, "assets", "common.js")).href);
const NS = "com.4enext-owlbear";
const KEY_ROLLS = NS + "/rolls";
const KEY_INITIATIVE = NS + "/initiative";
const KEY_COMBAT = NS + "/combat";

console.log("== B6 旧版残留：识别 / 仅 GM / 备份 / 安全清理");
{
  roomMeta = {
    [KEY_ROLLS]: { v: 1, updatedAt: 10, seq: 5, rows: [{ rollId: "r1", ts: 1 }, { rollId: "r2", ts: 2 }] },
    [KEY_INITIATIVE]: {
      v: 1, updatedAt: 100, phase: "idle", round: 1, surprise: false, activeId: "",
      entries: [{ tokenId: "old", name: "旧条目", init: 10, bonus: 2 }]
    },
    other: { big: "x".repeat(100) }
  };
  sceneMeta = { [KEY_COMBAT]: { v: 1, phase: "idle", round: 1, surprise: false, activeId: "", updatedAt: 200, migratedAt: 200 } };
  const u = await C.getRoomUsage();
  const kinds = (u.legacy || []).map((r) => r.kind + ":" + r.cleanable).sort();
  if (kinds.join(",") === "initiative:true,rolls:true" && u.legacyBytes > 0)
    ok("getRoomUsage 列出旧 rolls / 已迁移的旧 initiative（可清理）及体积");
  else bad("getRoomUsage legacy 字段不对：" + JSON.stringify({ kinds, legacy: u.legacy }));

  role = "PLAYER";
  const denied = await C.cleanupLegacyRoomData();
  if (!denied.ok && denied.reason === "role" && roomMeta[KEY_ROLLS].rows.length === 2)
    ok("非 GM 不能清理旧残留（不改房间数据）");
  else bad("非 GM 清理没有被拒绝：" + JSON.stringify(denied));

  role = "GM";
  const res = await C.cleanupLegacyRoomData();
  const backup = store["4enext/room-legacy-backup/room-v3"];
  if (res.ok && res.cleared.includes(KEY_ROLLS + "@room") && res.cleared.includes(KEY_INITIATIVE + "@room") &&
    roomMeta[KEY_ROLLS].rows.length === 0 && roomMeta[KEY_INITIATIVE].entries.length === 0)
    ok("GM 清理：旧 rolls 与已迁移的旧 initiative 清空（其余房间键不动）");
  else bad("清理结果不对：" + JSON.stringify({ res, rolls: roomMeta[KEY_ROLLS], init: roomMeta[KEY_INITIATIVE] }));
  if (backup && JSON.parse(backup).room.rolls.rows.length === 2 && JSON.parse(backup).room.initiative.entries.length === 1)
    ok("清理前备份到 localStorage[4enext/room-legacy-backup/<roomId>]（含原始旧数据）");
  else bad("没有清理前备份 / 备份内容不对：" + backup);
  if (roomMeta.other && roomMeta.other.big.length === 100) ok("未触碰其它房间键 / 当前有效数据");
  else bad("清理误伤其它房间键");
  if (broadcasts.some((b) => b.channel === NS + "/room-cleaned" && b.opts.destination === "LOCAL"))
    ok("清理后本地广播 CH_ROOM_CLEANED（后台刷新）");
  else bad("清理后没有广播 CH_ROOM_CLEANED");
}

console.log("== B6 安全边界：未迁移的旧先攻名单绝不能删");
{
  roomMeta = {
    [KEY_ROLLS]: { v: 1, updatedAt: 10, seq: 6, rows: [{ rollId: "r3", ts: 3 }] },
    [KEY_INITIATIVE]: { v: 1, updatedAt: 300, phase: "combat", round: 2, entries: [{ tokenId: "t", name: "未迁移", init: 9 }] }
  };
  sceneMeta = {};
  role = "GM";
  const res = await C.cleanupLegacyRoomData();
  if (res.ok && res.skipped.includes(KEY_INITIATIVE) && roomMeta[KEY_INITIATIVE].entries.length === 1 &&
    roomMeta[KEY_ROLLS].rows.length === 0)
    ok("没有 combat.migratedAt 时只清旧 rolls，旧 initiative 原样保留并标记 skipped");
  else bad("未迁移名单被误删 / 结果不对：" + JSON.stringify({ res, init: roomMeta[KEY_INITIATIVE], rolls: roomMeta[KEY_ROLLS] }));
  roomMeta[KEY_INITIATIVE].updatedAt = 400;
  sceneMeta[KEY_COMBAT] = { migratedAt: 200, updatedAt: 200 };
  const res2 = await C.cleanupLegacyRoomData();
  if (res2.ok && roomMeta[KEY_INITIATIVE].entries.length === 1 && res2.skipped.includes(KEY_INITIATIVE))
    ok("已迁移但旧名单比 migratedAt 新 → 仍保留（不做不确定的清理）");
  else bad("比迁移时间新的旧名单被误清：" + JSON.stringify({ res2, init: roomMeta[KEY_INITIATIVE] }));
}

console.log("== 绑定缓存 / diagnostic");
{
  if (typeof C.mayManageOwnedItem === "function" &&
    C.mayManageOwnedItem({ id: "t", createdUserId: "me" }, "PLAYER", "me") &&
    !C.mayManageOwnedItem({ id: "t", createdUserId: "other" }, "PLAYER", "me") &&
    C.mayManageOwnedItem({ id: "t", createdUserId: "other" }, "GM", "me"))
    ok("mayManageOwnedItem：GM 任意 / 玩家仅自己创建的 token");
  else bad("mayManageOwnedItem 权限口径不对");
  const rec = C.initBonusRecord(25, "c1");
  if (rec.v === 1 && rec.bonus === 25 && rec.cardId === "c1") ok("initBonusRecord 结构：{v:1,bonus,cardId,updatedAt}");
  else bad("initBonusRecord 结构不对：" + JSON.stringify(rec));
  if (typeof C.collectDiagnosticReport === "function" && typeof C.requestDiagSnapshot === "function")
    ok("common.js 提供诊断快照请求 / 合并（设置页用）");
  else bad("诊断 helper 缺失");
}

console.log(fail ? "\n" + fail + " 个问题" : "\n全部通过");
process.exit(fail ? 1 : 0);
