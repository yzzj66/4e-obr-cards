// v3.0 C12：绑定弹窗的纯逻辑（无 DOM、无 OBR）—— Node 自测可以直接 import。
// ---------------------------------------------------------------------------
// · createUnbindConfirm：解除绑定的「点两次确认」状态机（5 秒内第二次点击才通过）；
// · filterBindCards / bindCardSearchText：按名字 / 种族 / 职业 / 等级搜索（已有绑定高亮由页面做）；
// · addTokenToInitiative：绑定后把 token 加入先攻（已在先攻则原样保留；写失败给中文原因），
//   依赖（readInitiative / addEntry / entryFromItem / writeInitiative / getItems / getCards）全部注入，
//   页面传 initiative.js 的实现，测试传假实现。

export const UNBIND_CONFIRM_MS = 5000;
export const UNBIND_LABEL = "解除绑定";
export const UNBIND_CONFIRM_LABEL = "再点一次确认解除绑定";
export const JOIN_ADDED = "added";
export const JOIN_ALREADY = "already";

function errText(e) {
  return e && e.message ? e.message : String(e == null ? "" : e);
}

/**
 * 解除绑定二次确认状态机。
 *   click() 第一次 → false（进入确认，label 变成「再点一次确认解除绑定」）；
 *   5 秒内再点 → true（确认通过，清掉确认态，调用方这时才 bindToken(itemId, null)）；
 *   超过 5 秒未点 → isArmed() / label 自动回到未确认态（无需额外计时器也可判断）。
 * nowFn 可注入（测试用假时钟）。
 */
export function createUnbindConfirm(nowFn) {
  const now = typeof nowFn === "function" ? nowFn : function () { return Date.now(); };
  let armedUntil = 0;
  function isArmed() { return armedUntil > now(); }
  function arm() { armedUntil = now() + UNBIND_CONFIRM_MS; return armedUntil; }
  function disarm() { armedUntil = 0; }
  return {
    isArmed: isArmed,
    arm: arm,
    disarm: disarm,
    remaining: function () { return Math.max(0, armedUntil - now()); },
    get label() { return isArmed() ? UNBIND_CONFIRM_LABEL : UNBIND_LABEL; },
    click: function () {
      if (isArmed()) { disarm(); return true; }
      arm();
      return false;
    }
  };
}

/** 一张卡用于搜索的文字：卡名 + 卡面显示的名字/种族/职业/等级 + 原始 raceId/classId。 */
export function bindCardSearchText(card, meta) {
  const c = card || {};
  const m = meta || {};
  const ch = c.char || {};
  return [
    c.name, m.name,
    m.race, m.cls,
    m.level == null ? "" : "lv" + m.level,
    ch.name, ch.raceId, ch.classId
  ].filter(function (x) { return x != null && x !== ""; }).join(" ").toLowerCase();
}

/** 按搜索词过滤卡片（空格分词，每个词都要命中）。metaById 可以缺，缺了就当没有显示名。 */
export function filterBindCards(cards, metaById, query) {
  const list = Array.isArray(cards) ? cards : [];
  const q = String(query == null ? "" : query).trim().toLowerCase();
  if (!q) return list.slice();
  const terms = q.split(/\s+/).filter(Boolean);
  return list.filter(function (c) {
    if (!c) return false;
    const id = String(c.id == null ? "" : c.id);
    const text = bindCardSearchText(c, metaById && metaById[id]);
    return terms.every(function (term) { return text.indexOf(term) >= 0; });
  });
}

/**
 * 绑定成功后把 token 加入先攻（injectable）。
 * 返回 { ok:true, status:"added"|"already", state? } 或 { ok:false, message }。
 * · 已在先攻（按 tokenId 找到）→ 不重掷、不改写（原条目保留），status:"already"；
 * · 不在先攻 → entryFromItem → addEntry → writeInitiative；
 * · writeInitiative 不抛错但返回 .local（写不进时降级本机）也算失败：调用方要中文提示。
 */
export async function addTokenToInitiative(tokenId, deps) {
  if (!tokenId) return { ok: false, message: "加入先攻失败：没有选中 token" };
  if (!deps ||
    typeof deps.readInitiative !== "function" ||
    typeof deps.writeInitiative !== "function" ||
    typeof deps.addEntry !== "function" ||
    typeof deps.entryFromItem !== "function" ||
    typeof deps.getItems !== "function") {
    return { ok: false, message: "加入先攻失败：先攻模块没有加载" };
  }
  let state;
  try {
    state = await deps.readInitiative();
  } catch (e) {
    return { ok: false, message: "加入先攻失败：读取先攻数据失败（" + errText(e) + "）" };
  }
  if (!state || !Array.isArray(state.entries)) state = Object.assign({}, state || {}, { entries: [] });
  if (state.entries.some(function (e) { return e && e.tokenId === tokenId; })) {
    return { ok: true, status: JOIN_ALREADY, state: state };
  }
  let item = null;
  try {
    const list = await deps.getItems([tokenId]);
    item = list && list[0] ? list[0] : null;
  } catch (e) {
    return { ok: false, message: "加入先攻失败：读取 token 失败（" + errText(e) + "）" };
  }
  if (!item) return { ok: false, message: "加入先攻失败：这枚 token 已经不在了（可能被删掉 / 换了场景）" };
  let cards = [];
  if (typeof deps.getCards === "function") {
    try { cards = await deps.getCards(); } catch (e) { cards = []; }
  }
  let entry;
  try {
    entry = deps.entryFromItem(item, cards);
  } catch (e) {
    return { ok: false, message: "加入先攻失败：生成先攻条目失败（" + errText(e) + "）" };
  }
  let next;
  try {
    next = deps.addEntry(state, entry);
  } catch (e) {
    return { ok: false, message: "加入先攻失败：加入先攻名单失败（" + errText(e) + "）" };
  }
  const nextEntries = next && Array.isArray(next.entries) ? next.entries : [];
  if (!nextEntries.some(function (e) { return e && e.tokenId === tokenId; })) {
    return { ok: false, message: "加入先攻失败：先攻名单已满（最多 40 条）或没有写入" };
  }
  let res;
  try {
    res = await deps.writeInitiative(next);
  } catch (e) {
    return { ok: false, message: "加入先攻失败：写入先攻失败（" + errText(e) + "）" };
  }
  if (res && res.local) {
    return { ok: false, message: "加入先攻失败：先攻没能写进全桌数据，只记在本机（可能没有这枚 token 的修改权限）" };
  }
  if (res && Array.isArray(res.entries) && !res.entries.some(function (e) { return e && e.tokenId === tokenId; })) {
    return { ok: false, message: "加入先攻失败：先攻名单没有更新" };
  }
  return { ok: true, status: JOIN_ADDED, state: res || next };
}
