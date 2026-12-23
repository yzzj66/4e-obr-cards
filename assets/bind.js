// 绑定弹窗：把某张角色卡绑到右键点到的那枚 token 上。
// v3.0 C12：支持 ?join=1（选卡 → bindToken → 加入先攻）、?unbind=1（进入即进入「再点一次确认」态）、
// 普通模式解除也要二次确认（5 秒窗口，按钮文案会变），并修好已有绑定的高亮与按名字 / 种族 / 职业搜索。
import OBR from "../vendor/obr-sdk.js";
import { NS, getCards, getItemBinding, bindToken, notify, esc, onReady, mayManageOwnedItem } from "./common.js";
import { cardMeta } from "./glance.js";
import { addEntry, entryFromItem, readInitiative, writeInitiative } from "./initiative.js?v=3.1.4";
import {
  UNBIND_CONFIRM_LABEL, UNBIND_CONFIRM_MS, UNBIND_LABEL,
  addTokenToInitiative, createUnbindConfirm, filterBindCards
} from "./bind-core.js";

const params = new URLSearchParams(location.search);
const itemId = params.get("item") || "";
const joinMode = params.get("join") === "1";
const unbindMode = params.get("unbind") === "1";

const listEl = document.getElementById("list");
const subEl = document.getElementById("sub");
const unbindBtn = document.getElementById("unbind");
const searchEl = document.getElementById("q");
const msgEl = document.getElementById("bind-msg");

let cards = [];
let metaById = {};
let boundId = null;
let tokenName = "";
let role = "";
let playerId = "";
let tokenMissing = false;
let noPermission = false;
let busy = false;
let unbindTimer = 0;
const unbindConfirm = createUnbindConfirm();

function errText(e) {
  return e && e.message ? e.message : String(e == null ? "" : e);
}

function closeSelf() {
  OBR.modal.close(NS + "/bind").catch(function () { /* ignore */ });
}

function setMessage(text, tone) {
  if (!msgEl) return;
  msgEl.hidden = !text;
  msgEl.textContent = text || "";
  msgEl.className = "bind-msg" + (tone ? " " + tone : "");
}

function rowHtml(card, on) {
  let m = metaById[String(card.id)];
  if (!m) {
    try {
      m = cardMeta(card.char);
    } catch (e) {
      m = { level: card.level || 1, race: "", cls: "", hp: "?", maxHp: "?" };
    }
  }
  const ident = [m.race, m.cls].filter(Boolean).join(" · ");
  return '<button type="button" class="bind-row' + (on ? " cur" : "") + '" data-id="' + esc(card.id) + '"' +
    (on ? ' aria-current="true"' : "") + ">" +
    '<span class="n">' + esc(card.name) + (on ? '<span class="pill green">当前绑定</span>' : "") + "</span>" +
    '<span class="m">Lv' + esc(m.level) + (ident ? " · " + esc(ident) : "") +
    " · HP " + esc(m.hp) + "/" + esc(m.maxHp) + "</span></button>";
}

function renderList() {
  if (tokenMissing || noPermission) return;
  const shown = filterBindCards(cards, metaById, searchEl && searchEl.value);
  if (!cards.length) {
    listEl.innerHTML = '<div class="pop-empty">这个房间还没有角色卡。<br>先打开右下角的 4E 角色卡面板导入 JSON。</div>';
    return;
  }
  if (!shown.length) {
    listEl.innerHTML = '<div class="pop-empty">没有匹配的卡片。</div>';
    return;
  }
  listEl.innerHTML = shown.map(function (c) {
    return rowHtml(c, boundId != null && String(c.id) === String(boundId));
  }).join("");
  Array.prototype.forEach.call(listEl.querySelectorAll(".bind-row"), function (el) {
    el.addEventListener("click", function () {
      void doBind(el.getAttribute("data-id"));
    });
  });
}

function paintUnbind() {
  if (unbindTimer) { clearTimeout(unbindTimer); unbindTimer = 0; }
  const blocked = tokenMissing || noPermission;
  if (unbindBtn) {
    unbindBtn.hidden = blocked || !boundId;
    unbindBtn.textContent = unbindConfirm.isArmed() ? UNBIND_CONFIRM_LABEL : UNBIND_LABEL;
    unbindBtn.classList.toggle("confirming", unbindConfirm.isArmed());
    unbindBtn.setAttribute("aria-label", unbindBtn.textContent);
  }
  if (unbindBtn && !blocked && boundId && unbindConfirm.isArmed()) {
    unbindTimer = setTimeout(function () {
      unbindTimer = 0;
      if (!unbindConfirm.isArmed()) {
        paintUnbind();
        return;
      }
      /* 5 秒到点 → 自动取消确认态、按钮文案还原（还要再点两次才解绑）。 */
      unbindConfirm.disarm();
      paintUnbind();
    }, UNBIND_CONFIRM_MS + 30);
  }
}

/** 读取最新的 token + 身份，校验「GM 任意 / 玩家只能自己创建的 token」。 */
async function checkCanEditToken(prefix) {
  const head = prefix || "绑定失败";
  let items = [];
  try {
    items = await OBR.scene.items.getItems([itemId]);
  } catch (e) {
    return { ok: false, message: head + "：读取 token 失败（" + errText(e) + "）" };
  }
  const fresh = items && items[0];
  if (!fresh) return { ok: false, message: head + "：这枚 token 不存在（可能被删掉 / 换了场景）" };
  try { role = await OBR.player.getRole(); } catch (e) { /* 保留上次 */ }
  try { playerId = await OBR.player.getId(); } catch (e) { /* 保留上次 */ }
  if (role !== "GM" && !mayManageOwnedItem(fresh, role, playerId)) {
    return { ok: false, message: head + "：没有这个 token 的修改权限（只能绑定自己创建的 token）" };
  }
  tokenName = fresh.name || tokenName;
  return { ok: true, item: fresh };
}

async function doBind(cardId) {
  if (busy) return;
  /* 选卡绑定会取消尚未确认的「解除绑定」二次确认（避免残留确认态）。 */
  if (unbindConfirm.isArmed()) { unbindConfirm.disarm(); paintUnbind(); }
  if (!itemId) {
    setMessage("绑定失败：没有 token 参数", "error");
    notify("绑定失败：没有 token 参数", "ERROR");
    return;
  }
  const check = await checkCanEditToken("绑定失败");
  if (!check.ok) {
    setMessage(check.message, "error");
    notify(check.message, "ERROR");
    return;
  }
  busy = true;
  setMessage(cardId ? "正在绑定角色卡…" : "正在解除绑定…", "");
  try {
    await bindToken(itemId, cardId);
    boundId = cardId || null;
    if (cardId && joinMode) {
      const joined = await addTokenToInitiative(itemId, {
        readInitiative: readInitiative,
        writeInitiative: writeInitiative,
        addEntry: addEntry,
        entryFromItem: entryFromItem,
        getItems: function (ids) { return OBR.scene.items.getItems(ids); },
        getCards: getCards
      });
      if (!joined.ok) {
        const failMsg = "角色卡已绑定，但" + (joined.message || "加入先攻失败");
        setMessage(failMsg, "error");
        notify(failMsg, "ERROR");
        return;
      }
      const doneMsg = joined.status === "already"
        ? "已绑定角色卡；这枚 token 已在先攻里，原条目保留"
        : "已绑定角色卡并加入先攻（先攻条已更新）";
      setMessage(doneMsg, "ok");
      /* 通知中心只放行 ERROR / WARNING（v1.7.8）：成功说明用 WARNING 显示，不静默。 */
      notify(doneMsg, "WARNING");
      closeSelf();
      return;
    }
    setMessage(cardId ? "已绑定角色卡" : "已解除绑定", "ok");
    closeSelf();
  } catch (e) {
    console.error("[4enext] 绑定失败", e);
    const failMsg = "绑定失败：可能没有这个 token 的修改权限（" + errText(e) + "）";
    setMessage(failMsg, "error");
    notify(failMsg, "ERROR");
  } finally {
    busy = false;
    renderList();
  }
}

async function doUnbind() {
  if (busy) return;
  const check = await checkCanEditToken("解除绑定失败");
  if (!check.ok) {
    setMessage(check.message, "error");
    notify(check.message, "ERROR");
    paintUnbind();
    return;
  }
  busy = true;
  setMessage("正在解除绑定…", "");
  try {
    await bindToken(itemId, null);
    boundId = null;
    setMessage("已解除绑定", "ok");
    closeSelf();
  } catch (e) {
    console.error("[4enext] 解除绑定失败", e);
    const failMsg = "解除绑定失败：" + errText(e) + "（可能没有这个 token 的修改权限）";
    setMessage(failMsg, "error");
    notify(failMsg, "ERROR");
  } finally {
    busy = false;
    renderList();
    paintUnbind();
  }
}

if (searchEl) searchEl.addEventListener("input", renderList);
document.getElementById("cancel").addEventListener("click", closeSelf);
if (unbindBtn) unbindBtn.addEventListener("click", function () {
  if (busy || tokenMissing || noPermission || !boundId) return;
  if (!unbindConfirm.click()) {
    /* 第一次点击：只进入确认态（5 秒有效），不写任何数据。 */
    setMessage("再点一次「" + UNBIND_LABEL + "」确认解除绑定（5 秒内有效）", "warn");
    paintUnbind();
    return;
  }
  setMessage("", "");
  paintUnbind();
  void doUnbind();
});

async function init() {
  setMessage("");
  if (!itemId) {
    tokenMissing = true;
    if (subEl) subEl.textContent = "缺少 token 参数";
    if (listEl) listEl.innerHTML = '<div class="pop-empty">没有 token 参数：请在 token 上右键重新打开绑定弹窗。</div>';
    if (unbindBtn) unbindBtn.hidden = true;
    return;
  }
  let token = null;
  try {
    const items = await OBR.scene.items.getItems([itemId]);
    token = items && items[0] ? items[0] : null;
  } catch (e) { token = null; }
  if (!token) {
    tokenMissing = true;
    if (subEl) subEl.textContent = "未找到 token（可能已删掉 / 换了场景）";
    if (listEl) listEl.innerHTML = '<div class="pop-empty">这枚 token 不存在或已经不在当前场景，绑定会失败。请关闭后对着存在的 token 重新右键。</div>';
    if (unbindBtn) unbindBtn.hidden = true;
    if (searchEl) searchEl.disabled = true;
    return;
  }
  tokenName = token.name || "";
  try { role = await OBR.player.getRole(); } catch (e) { role = ""; }
  try { playerId = await OBR.player.getId(); } catch (e) { playerId = ""; }
  if (role !== "GM" && !mayManageOwnedItem(token, role, playerId)) {
    noPermission = true;
    if (subEl) subEl.textContent = "没有权限：只能绑定 / 解除自己创建的 token";
    if (listEl) listEl.innerHTML = '<div class="pop-empty">没有修改这枚 token 的权限。请让城主来绑定，或选择自己创建的 token。</div>';
    if (unbindBtn) unbindBtn.hidden = true;
    if (searchEl) searchEl.disabled = true;
    return;
  }
  try {
    cards = await getCards();
  } catch (e) {
    cards = [];
    if (listEl) listEl.innerHTML = '<div class="pop-empty">读取角色卡失败：' + esc(errText(e)) + '<br>请关闭后重开，或先在角色卡面板里重新导入。</div>';
    if (subEl) subEl.textContent = "读取角色卡失败";
    return;
  }
  metaById = {};
  for (const c of cards) {
    if (!c || c.id == null) continue;
    try { metaById[String(c.id)] = cardMeta(c.char); } catch (e) { metaById[String(c.id)] = null; }
  }
  try { boundId = await getItemBinding(itemId); } catch (e) { boundId = null; }
  if (boundId != null) boundId = String(boundId);
  const sub = [];
  sub.push("token：" + (tokenName || "(未命名)"));
  sub.push(boundId ? "已绑定" : "未绑定");
  if (joinMode) sub.push("选卡后绑定并加入先攻");
  if (unbindMode) sub.push("解除绑定需再次确认");
  if (subEl) subEl.textContent = sub.join(" · ");
  renderList();
  if (unbindMode && boundId) {
    unbindConfirm.arm();
    setMessage("再点一次「" + UNBIND_LABEL + "」确认解除绑定（5 秒内有效）", "warn");
  }
  paintUnbind();
  if (searchEl && !searchEl.disabled) searchEl.focus();
}

onReady(function () {
  void init();
});
