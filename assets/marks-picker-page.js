// 3.1：固定 12 个 4E 状态的选择器（mark-picker.html）。
// 内嵌在右键菜单（OBR.contextMenu.embed）里，像 Marked! 的 Mark It 一样：搜索 + 两列按钮直接点。
// 点标签 = 给选中的 token 挂上 / 摘掉；多选时整批挂上 / 摘掉。只保留固定状态，不读 room 配置。
import OBR, { buildCurve, buildText } from "../vendor/obr-sdk.js";
import { CH_MARKS_CHANGED, KEY_MARK_ITEM, PLUGIN_VERSION, esc, notify, onReady } from "./common.js";
import {
  MARK_ITEM_VERSION, attachedMarkIds, defaultMarksConfig, layoutMarkLabels, roundedRectPoints
} from "./marks-core.js?v=3.1.4";

const params = new URLSearchParams(location.search);
const EMBED = /^(1|true)$/i.test(String(params.get("contextmenu") || ""));
const explicitIds = String(params.get("tokens") || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
let selectedIds = explicitIds.slice();
let config = defaultMarksConfig();
let tokens = [];
let allItems = [];
let attached = {}; /* tokenId -> { labelId: true } */
let role = "";
let playerId = "";
let blockedCount = 0;
let busy = false;
let renderSeq = 0;
let filterText = "";
let gridDpi = 150;

const searchEl = document.getElementById("mp-search");
const groupsEl = document.getElementById("mp-groups");
const msgEl = document.getElementById("mp-msg");

if (EMBED && document.body) document.body.classList.add("is-embed");

function msg(text) { if (msgEl) msgEl.textContent = text || ""; }
function allLabels() { return config.labels; }
function labelById(id) { return config.labels.filter(function (l) { return l.id === id; })[0] || null; }

function scheduleReload() {
  if (busy) return;
  const seq = ++renderSeq;
  setTimeout(function () {
    if (seq !== renderSeq || busy) return;
    void loadAll().then(function () { if (seq === renderSeq) renderAll(); });
  }, 80);
}

async function loadAll() {
  if (!explicitIds.length) {
    try { selectedIds = ((await OBR.player.getSelection()) || []).map(String); }
    catch (eSel) { selectedIds = []; }
  }
  try { allItems = (await OBR.scene.items.getItems()) || []; } catch (eItems) { allItems = []; }
  try { role = await OBR.player.getRole(); } catch (eRole) { role = ""; }
  try { playerId = await OBR.player.getId(); } catch (ePid) { playerId = ""; }
  try {
    if (OBR.scene.grid && typeof OBR.scene.grid.getDpi === "function") {
      const d = Number(await OBR.scene.grid.getDpi());
      if (isFinite(d) && d > 0) gridDpi = d;
    }
  } catch (eDpi) { /* 保留 150 基准 */ }
  const byId = {};
  for (const it of allItems) if (it && it.id) byId[String(it.id)] = it;
  const raw = selectedIds.map(function (id) { return byId[id]; }).filter(function (it) { return it && it.type === "IMAGE"; });
  const allowed = [];
  blockedCount = 0;
  for (const it of raw) {
    if (role === "GM" || (playerId && it.createdUserId === playerId)) allowed.push(it);
    else blockedCount++;
  }
  tokens = allowed;
  attached = {};
  for (const t of tokens) {
    const box = {};
    for (const id of attachedMarkIds(allItems, String(t.id))) box[id] = true;
    attached[String(t.id)] = box;
    /* v3.1.2：排版的真实 bounds（与 background 同口径）；token.width*scale 不可靠。 */
    try {
      const b = await OBR.scene.items.getItemBounds([String(t.id)]);
      if (b && b.center) t.__markBounds = b;
    } catch (eBounds) { /* 拿不到就退回旧兜底 */ }
  }
}

function anyAttached(labelId) {
  for (const t of tokens) if (attached[String(t.id)] && attached[String(t.id)][labelId]) return true;
  return false;
}
function allAttached(labelId) {
  if (!tokens.length) return false;
  for (const t of tokens) if (!attached[String(t.id)] || !attached[String(t.id)][labelId]) return false;
  return true;
}

function renderAll() {
  if (!groupsEl) return;
  const q = filterText.trim().toLowerCase();
  if (!tokens.length) {
    groupsEl.innerHTML = "";
    if (blockedCount > 0) msg("只能给自己创建的 token 挂状态；别人的 token 请让城主操作");
    else msg("没有选中的图片 token");
    return;
  }
  if (blockedCount > 0) msg("已忽略没有权限的 token（只能操作自己创建的 token）");
  else if (!busy && !msgEl.textContent) msg("");
  const shown = allLabels().filter(function (l) { return !q || l.name.toLowerCase().indexOf(q) >= 0; });
  if (!shown.length) {
    groupsEl.innerHTML = '<div class="mp-empty">没有匹配的状态</div>';
    return;
  }
  groupsEl.innerHTML = shown.map(function (l) {
    const on = tokens.length === 1 && !!attached[String(tokens[0].id)][l.id];
    const partial = tokens.length > 1 && anyAttached(l.id) && !allAttached(l.id);
    return '<button type="button" class="mp-chip' + (on ? " on" : "") + (partial ? " partial" : "") +
      '" data-label="' + esc(l.id) + '" aria-pressed="' + (on ? "true" : "false") + '" title="' +
      esc(l.name + " · " + (on ? "点击摘掉" : "点击挂上")) + '" style="--mc:' + esc(l.color) + '">' +
      '<i aria-hidden="true"></i><span>' + esc(l.name) + "</span></button>";
  }).join("");
  Array.prototype.forEach.call(groupsEl.querySelectorAll(".mp-chip"), function (b) {
    b.addEventListener("click", function () { void toggle(b.getAttribute("data-label")); });
  });
}

function markMeta(tokenId, label, layout, kind, prev) {
  return Object.assign({}, prev && typeof prev === "object" ? prev : {}, {
    v: MARK_ITEM_VERSION, kind: kind, tokenId: String(tokenId), labelId: label.id, name: label.name,
    color: layout.color, size: layout.fontSize, updatedAt: Date.now(),
    layoutSig: JSON.stringify(layout) /* 与 background sync 的跳过判等一致 */
  });
}

function buildTextBox(token, label, layout) {
  return buildText()
    .plainText(label.name).textType("PLAIN").textAlign("CENTER").textAlignVertical("MIDDLE")
    .fontFamily("Roboto, sans-serif").fontSize(layout.fontSize).fontWeight(700)
    .fillColor(layout.color).fillOpacity(1)
    .strokeColor("#000000").strokeOpacity(0).strokeWidth(0)
    .lineHeight(1.0).padding(0).width(layout.width).height(layout.height)
    .position({ x: layout.textX, y: layout.textY })
    .layer("TEXT").attachedTo(String(token.id)).locked(true).disableHit(true).visible(true)
    .disableAutoZIndex(true).zIndex(20000)
    .disableAttachmentBehavior(["ROTATION", "SCALE"])
    .metadata({ [KEY_MARK_ITEM]: markMeta(token.id, label, layout, "text") })
    .build();
}

function buildBox(token, label, layout) {
  return buildCurve()
    .points(roundedRectPoints(layout.width, layout.height, layout.radius, 24))
    .position({ x: layout.x, y: layout.y })
    .tension(0).closed(true)
    .fillColor(layout.boxFillColor).fillOpacity(layout.boxFillOpacity)
    .strokeColor(layout.color).strokeOpacity(layout.boxStrokeOpacity).strokeWidth(layout.borderWidth)
    .layer("TEXT").attachedTo(String(token.id)).locked(true).disableHit(true).visible(true)
    .disableAutoZIndex(true).zIndex(19990)
    .disableAttachmentBehavior(["ROTATION", "SCALE"])
    .metadata({ [KEY_MARK_ITEM]: markMeta(token.id, label, layout, "box") })
    .build();
}

function patchTextBox(draft, token, label, layout) {
  if (!draft.text || typeof draft.text !== "object") draft.text = {};
  const t = draft.text;
  t.type = "PLAIN";
  t.plainText = label.name;
  t.width = layout.width;
  t.height = layout.height;
  t.style = Object.assign({}, t.style || {}, {
    padding: 0, fontFamily: "Roboto, sans-serif", fontSize: layout.fontSize, fontWeight: 700,
    textAlign: "CENTER", textAlignVertical: "MIDDLE",
    fillColor: layout.color, fillOpacity: 1,
    strokeColor: "#000000", strokeOpacity: 0, strokeWidth: 0, lineHeight: 1.0
  });
  draft.position = { x: layout.textX, y: layout.textY };
  draft.name = "状态：" + label.name;
  draft.layer = "TEXT";
  draft.locked = true;
  draft.disableHit = true;
  draft.visible = true;
  draft.attachedTo = String(token.id);
  if (!draft.metadata || typeof draft.metadata !== "object") draft.metadata = {};
  draft.metadata[KEY_MARK_ITEM] = markMeta(token.id, label, layout, "text", draft.metadata[KEY_MARK_ITEM]);
}

function patchBox(draft, token, label, layout) {
  draft.points = roundedRectPoints(layout.width, layout.height, layout.radius, 24);
  draft.position = { x: layout.x, y: layout.y };
  draft.style = Object.assign({}, draft.style || {}, {
    fillColor: layout.boxFillColor, fillOpacity: layout.boxFillOpacity,
    strokeColor: layout.color, strokeOpacity: layout.boxStrokeOpacity,
    strokeWidth: layout.borderWidth, tension: 0, closed: true
  });
  draft.name = "状态框：" + label.name;
  draft.layer = "TEXT";
  draft.locked = true;
  draft.disableHit = true;
  draft.visible = true;
  draft.attachedTo = String(token.id);
  if (!draft.metadata || typeof draft.metadata !== "object") draft.metadata = {};
  draft.metadata[KEY_MARK_ITEM] = markMeta(token.id, label, layout, "box", draft.metadata[KEY_MARK_ITEM]);
}

function mapMarks(items) {
  const out = {};
  for (const it of Array.isArray(items) ? items : []) {
    if (!it || (it.type !== "TEXT" && it.type !== "CURVE") || !it.metadata) continue;
    const m = it.metadata[KEY_MARK_ITEM];
    if (!m || typeof m !== "object") continue;
    const tid = String(m.tokenId || it.attachedTo || "");
    const lid = String(m.labelId || "");
    if (!tid || !lid) continue;
    if (!out[tid]) out[tid] = {};
    if (!out[tid][lid]) out[tid][lid] = [];
    const kind = m.kind === "box" || m.kind === "text" ? m.kind : (it.type === "CURVE" ? "box" : "text");
    out[tid][lid].push({ item: it, kind: kind });
  }
  return out;
}

async function toggle(labelId) {
  if (busy || !labelId || !tokens.length) return;
  const label = labelById(labelId);
  if (!label) return;
  busy = true;
  msg("保存中…");
  try {
    const fresh = (await OBR.scene.items.getItems()) || [];
    const byTL = mapMarks(fresh);
    const freshAttached = {};
    for (const token of tokens) freshAttached[String(token.id)] = attachedMarkIds(fresh, String(token.id));
    let removeAll = true;
    for (const t of tokens) if (freshAttached[String(t.id)].indexOf(labelId) < 0) removeAll = false;

    const removeIds = [];
    const updates = [];
    const addItems = [];
    for (const token of tokens) {
      const tid = String(token.id);
      const ids = {};
      for (const lid of freshAttached[tid]) ids[lid] = true;
      if (removeAll) delete ids[labelId];
      else ids[labelId] = true;
      const labels = config.labels.filter(function (l) { return ids[l.id]; });
      let markBounds = null;
      try { markBounds = await OBR.scene.items.getItemBounds([tid]); } catch (eBounds) { markBounds = null; }
      if (!markBounds || !markBounds.center) markBounds = token.__markBounds || null;
      const layoutToken = markBounds ? Object.assign({}, token, { bounds: markBounds }) : token;
      const layouts = layoutMarkLabels(layoutToken, labels, config, gridDpi);
      const layoutBy = {};
      for (let i = 0; i < labels.length; i++) layoutBy[labels[i].id] = layouts[i];
      const existing = byTL[tid] || {};
      for (const lid of Object.keys(existing)) {
        const bucket = existing[lid];
        if (!ids[lid]) {
          for (const x of bucket) removeIds.push(String(x.item.id));
          continue;
        }
        const seenKind = {};
        for (const x of bucket) {
          if (seenKind[x.kind]) { removeIds.push(String(x.item.id)); continue; }
          seenKind[x.kind] = true;
          updates.push({ id: String(x.item.id), kind: x.kind, label: labelById(lid), layout: layoutBy[lid], token: token });
        }
      }
      for (const l of labels) {
        const bucket = existing[l.id] || [];
        let hasText = false, hasBox = false;
        for (const x of bucket) { if (x.kind === "text") hasText = true; else if (x.kind === "box") hasBox = true; }
        if (!hasText) addItems.push(buildTextBox(token, l, layoutBy[l.id]));
        if (!hasBox) addItems.push(buildBox(token, l, layoutBy[l.id]));
      }
    }
    if (removeIds.length) await OBR.scene.items.deleteItems(removeIds);
    if (updates.length) {
      const byId = {};
      for (const u of updates) byId[u.id] = u;
      await OBR.scene.items.updateItems(Object.keys(byId), function (drafts) {
        for (const d of drafts) {
          const u = d && byId[String(d.id)];
          if (!u || !u.label || !u.layout) continue;
          if (u.kind === "box") patchBox(d, u.token, u.label, u.layout);
          else patchTextBox(d, u.token, u.label, u.layout);
        }
      });
    }
    if (addItems.length) await OBR.scene.items.addItems(addItems);
    await loadAll();
    busy = false;
    renderAll();
    msg(removeAll ? ("已摘掉「" + label.name + "」") : ("已挂上「" + label.name + "」"));
    setTimeout(function () { if (!busy && msgEl && msgEl.textContent.indexOf("已") === 0) msg(""); }, 1400);
  } catch (e) {
    console.error("[4enext] 切换状态失败", e);
    busy = false;
    msg("操作失败：" + (e && e.message ? e.message : e));
    try { notify("切换状态失败：可能没有这枚 token 的修改权限", "ERROR"); } catch (eN) { /* 忽略 */ }
  } finally {
    if (busy) busy = false;
    renderAll();
  }
}

if (searchEl) searchEl.addEventListener("input", function () { filterText = String(searchEl.value || ""); renderAll(); });

onReady(async function () {
  try {
    await loadAll();
    renderAll();
    try {
      if (OBR.player && typeof OBR.player.onChange === "function") OBR.player.onChange(function () { scheduleReload(); });
      if (OBR.scene.items && typeof OBR.scene.items.onChange === "function") OBR.scene.items.onChange(function () { scheduleReload(); });
      if (OBR.scene.grid && typeof OBR.scene.grid.onChange === "function") OBR.scene.grid.onChange(function () { scheduleReload(); });
    } catch (eSub) { /* 忽略 */ }
  } catch (e) {
    msg("读取状态失败：" + (e && e.message ? e.message : e));
  }
});
