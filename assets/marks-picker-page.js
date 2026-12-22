// 3.0：右键「状态」打开的选择器（marks-picker.html）。
// 点标签 = 给这一枚 token 挂上 / 摘掉；多选时整批挂上 / 摘掉，不显示单枚高亮。
import OBR, { buildText } from "../vendor/obr-sdk.js";
import {
  CH_MARKS_CHANGED, CH_OPEN_MARKS, ID_MARKS_PICKER, KEY_MARKS, KEY_MARK_ITEM, PLUGIN_VERSION,
  esc, notify, onReady
} from "./common.js";
import {
  activeMarkLabels, attachedMarkIds, labelsForAttached, layoutMarkLabels, normalizeMarksConfig
} from "./marks-core.js?v=3.0.0";

const params = new URLSearchParams(location.search);
let tokenIds = String(params.get("tokens") || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
let config = normalizeMarksConfig(null);
let tokens = [];
let allItems = [];
let attached = {}; /* tokenId -> { labelId: true } */
let busy = false;
let renderSeq = 0;

const groupsEl = document.getElementById("mp-groups");
const targetEl = document.getElementById("mp-target");
const footEl = document.getElementById("mp-foot");
const msgEl = document.getElementById("mp-msg");
const closeBtn = document.getElementById("mp-close");
const editBtn = document.getElementById("mp-edit");

function msg(text) {
  if (msgEl) msgEl.textContent = text || "";
}

function capLabel(s) { return s ? String(s) : ""; }

async function loadAll() {
  try {
    const room = (await OBR.room.getMetadata()) || {};
    let scene = {};
    try { scene = (await OBR.scene.getMetadata()) || {}; } catch (eS) { scene = {}; }
    const a = room[KEY_MARKS], b = scene[KEY_MARKS];
    const at = a && typeof a.updatedAt === "number" ? a.updatedAt : -1;
    const bt = b && typeof b.updatedAt === "number" ? b.updatedAt : -1;
    config = normalizeMarksConfig(bt > at ? b : (a || b));
  } catch (e) { config = normalizeMarksConfig(null); }
  if (!tokenIds.length) {
    try {
      const sel = await OBR.player.getSelection();
      if (sel && sel.length) tokenIds = sel.map(String);
    } catch (eSel) { /* 忽略 */ }
  }
  try { allItems = (await OBR.scene.items.getItems()) || []; } catch (eItems) { allItems = []; }
  const byId = {};
  for (const it of allItems) if (it && it.id) byId[String(it.id)] = it;
  tokens = tokenIds.map(function (id) { return byId[id]; }).filter(function (it) { return it && it.type === "IMAGE"; });
  attached = {};
  for (const t of tokens) {
    const ids = attachedMarkIds(allItems, String(t.id));
    const box = {};
    for (const id of ids) box[id] = true;
    attached[String(t.id)] = box;
  }
  if (targetEl) targetEl.textContent = tokens.length === 1
    ? ("目标：" + (tokens[0].name || "未命名 token"))
    : (tokens.length > 1 ? ("目标：" + tokens.length + " 枚 token（一起挂 / 摘）") : "目标：没有选中 token");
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

function renderGroups() {
  if (!groupsEl) return;
  if (!tokens.length) {
    groupsEl.innerHTML = '<div class="mp-empty">没有选中图片 token。<br>关掉这个窗口，在地图上右键 token →「状态」。</div>';
    return;
  }
  const active = activeMarkLabels(config);
  if (!active.length) {
    groupsEl.innerHTML = '<div class="mp-empty">当前没有启用的状态标签。<br>点下方「打开状态配置」添加并启用标签。</div>';
    return;
  }
  let html = "";
  for (const g of config.groups) {
    const list = active.filter(function (l) { return l.group === g.id; });
    if (!list.length) continue;
    html += '<section class="mp-group"><div class="mp-ghead">' + esc(g.name) + '<span>' + list.length + "</span></div><div class=\"mp-chips\">";
    for (const l of list) {
      const on = tokens.length === 1 && !!attached[String(tokens[0].id)][l.id];
      const partial = tokens.length > 1 && anyAttached(l.id) && !allAttached(l.id);
      html += '<button type="button" class="mp-chip' + (on ? " on" : "") + (partial ? " partial" : "") + '" data-label="' + esc(l.id) +
        '" aria-pressed="' + (on ? "true" : "false") + '" title="' + esc(l.name + " · " + (on ? "点击摘掉" : "点击挂上")) + '">' +
        '<i style="background:' + esc(l.color) + '"></i>' + esc(l.name) + "</button>";
    }
    html += "</div></section>";
  }
  groupsEl.innerHTML = html;
  Array.prototype.forEach.call(groupsEl.querySelectorAll(".mp-chip"), function (b) {
    b.addEventListener("click", function () { void toggle(b.getAttribute("data-label")); });
  });
}

function freshId() {
  try {
    if (typeof crypto !== "undefined" && crypto && typeof crypto.randomUUID === "function") return "mark-" + crypto.randomUUID();
  } catch (e) { /* 忽略 */ }
  return "mark-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
}

function newMarkItem(token, label, layout) {
  const meta = {
    v: 1, tokenId: String(token.id), labelId: label.id, name: label.name,
    direction: layout.direction, color: layout.color, size: layout.fontSize,
    opacity: layout.opacity, stroke: layout.stroke, updatedAt: Date.now()
  };
  return buildText()
    .plainText(layout.name).textType("PLAIN").textAlign("CENTER").textAlignVertical("MIDDLE")
    .fontFamily("Roboto, sans-serif").fontSize(layout.fontSize).fontWeight(600)
    .fillColor(layout.color).fillOpacity(layout.opacity)
    .strokeColor("#000000").strokeOpacity(0.92).strokeWidth(layout.stroke)
    .lineHeight(1.05).width(layout.width).height(layout.height)
    .position({ x: layout.x, y: layout.y })
    .layer("TEXT").attachedTo(String(token.id)).locked(true).disableHit(true).visible(true)
    .disableAutoZIndex(true).zIndex(20000)
    .disableAttachmentBehavior(["ROTATION", "SCALE"])
    .metadata({ [KEY_MARK_ITEM]: meta })
    .build();
}

function patchExisting(draft, label, layout) {
  if (!draft.text || typeof draft.text !== "object") draft.text = {};
  const t = draft.text;
  t.type = "PLAIN";
  t.plainText = label.name;
  t.width = layout.width;
  t.height = layout.height;
  t.style = Object.assign({}, t.style || {}, {
    padding: 0, fontFamily: "Roboto, sans-serif", fontSize: layout.fontSize, fontWeight: 600,
    textAlign: "CENTER", textAlignVertical: "MIDDLE",
    fillColor: layout.color, fillOpacity: layout.opacity,
    strokeColor: "#000000", strokeOpacity: 0.92, strokeWidth: layout.stroke, lineHeight: 1.05
  });
  draft.position = { x: layout.x, y: layout.y };
  draft.name = "状态：" + label.name;
  draft.layer = "TEXT";
  draft.locked = true;
  draft.disableHit = true;
  draft.visible = true;
  draft.attachedTo = String(draft.metadata && draft.metadata[KEY_MARK_ITEM] ? draft.metadata[KEY_MARK_ITEM].tokenId : draft.attachedTo || "");
  if (!draft.metadata || typeof draft.metadata !== "object") draft.metadata = {};
  draft.metadata[KEY_MARK_ITEM] = Object.assign({}, draft.metadata[KEY_MARK_ITEM] || {}, {
    v: 1, tokenId: draft.attachedTo, labelId: label.id, name: label.name,
    direction: layout.direction, color: layout.color, size: layout.fontSize,
    opacity: layout.opacity, stroke: layout.stroke, updatedAt: Date.now()
  });
}

function markItemsByTokenLabel(items) {
  const out = {};
  for (const it of items) {
    if (!it || it.type !== "TEXT" || !it.metadata) continue;
    const m = it.metadata[KEY_MARK_ITEM];
    if (!m || typeof m !== "object") continue;
    const tid = String(m.tokenId || it.attachedTo || "");
    const lid = String(m.labelId || "");
    if (!tid || !lid) continue;
    if (!out[tid]) out[tid] = {};
    if (!out[tid][lid]) out[tid][lid] = [];
    out[tid][lid].push(it);
  }
  return out;
}

async function toggle(labelId) {
  if (busy || !labelId || !tokens.length) return;
  const label = config.labels.filter(function (l) { return l.id === labelId && l.active; })[0];
  if (!label) return;
  const removeAll = allAttached(labelId);
  busy = true;
  msg("保存中…");
  try {
    const items = (await OBR.scene.items.getItems()) || [];
    const byTL = markItemsByTokenLabel(items);
    const labelOrder = {};
    config.labels.forEach(function (l, i) { labelOrder[l.id] = i; });
    const removeIds = [];
    const addItems = [];
    const updates = []; /* {id, token, label, layout, meta} */
    for (const token of tokens) {
      const tid = String(token.id);
      const current = Object.assign({}, attached[tid] || {});
      const labelIds = {};
      for (const t of allItems.concat(items)) {
        if (!t || t.type !== "TEXT" || !t.metadata) continue;
        const m = t.metadata[KEY_MARK_ITEM];
        if (m && String(m.tokenId || t.attachedTo || "") === tid) labelIds[String(m.labelId || "")] = true;
      }
      for (const lid of Object.keys(current)) if (current[lid]) labelIds[lid] = true;
      if (removeAll) delete labelIds[labelId];
      else labelIds[labelId] = true;
      const labels = config.labels.filter(function (l) { return l.active && labelIds[l.id]; });
      const activeIds = {};
      labels.forEach(function (l) { activeIds[l.id] = true; });
      const layouts = layoutMarkLabels(token, labels, config);
      const layoutBy = {};
      labels.forEach(function (l, i) { layoutBy[l.id] = layouts[i]; });
      const tokenLabelItems = byTL[tid] || {};
      for (const lid of Object.keys(tokenLabelItems)) {
        for (const it of tokenLabelItems[lid]) {
          if (!labelIds[lid] || !activeIds[lid]) {
            removeIds.push(String(it.id));
          } else {
            const up = { id: String(it.id), tokenId: tid, label: config.labels.filter(function (l) { return l.id === lid; })[0], layout: layoutBy[lid] };
            if (up.label && up.layout) updates.push(up);
          }
        }
      }
      if (!removeAll && !(current[labelId])) {
        addItems.push(newMarkItem(token, label, layoutBy[labelId]));
      }
    }
    if (removeIds.length) await OBR.scene.items.deleteItems(removeIds);
    if (addItems.length) await OBR.scene.items.addItems(addItems);
    if (updates.length) {
      const byId = {};
      for (const u of updates) byId[u.id] = u;
      await OBR.scene.items.updateItems(Object.keys(byId), function (drafts) {
        for (const d of drafts) {
          const u = d && byId[String(d.id)];
          if (!u) continue;
          patchExisting(d, u.label, u.layout);
        }
      });
    }
    await loadAll();
    renderGroups();
    msg(removeAll ? ("已摘掉「" + label.name + "」") : ("已挂上「" + label.name + "」"));
    try {
      await OBR.broadcast.sendMessage(CH_MARKS_CHANGED, { at: Date.now() }, { destination: "LOCAL" });
    } catch (eBc) { /* 忽略 */ }
  } catch (e) {
    console.error("[4enext] 切换状态失败", e);
    msg("操作失败：" + (e && e.message ? e.message : e));
    try { notify("切换状态失败：可能没有这枚 token 的修改权限", "ERROR"); } catch (eN) { /* 忽略 */ }
  } finally {
    busy = false;
    renderGroups();
  }
}

function closeSelf() {
  try { OBR.popover.close(ID_MARKS_PICKER).catch(function () {}); } catch (e) { /* 忽略 */ }
}

if (closeBtn) closeBtn.addEventListener("click", closeSelf);
if (editBtn) editBtn.addEventListener("click", async function () {
  try { await OBR.broadcast.sendMessage(CH_OPEN_MARKS, { at: Date.now() }, { destination: "LOCAL" }); } catch (e) { /* 忽略 */ }
});

onReady(async function () {
  try {
    await loadAll();
    renderGroups();
    if (footEl) footEl.textContent = "v" + PLUGIN_VERSION + " · 点一下挂上，再点摘掉";
    try {
      OBR.room.onMetadataChange(function () { void loadAll().then(renderGroups); });
      OBR.scene.items.onChange(function () {
        if (busy) return;
        const seq = ++renderSeq;
        setTimeout(function () {
          if (seq !== renderSeq || busy) return;
          void loadAll().then(function () { if (seq === renderSeq) renderGroups(); });
        }, 80);
      });
    } catch (eSub) { /* 忽略 */ }
  } catch (e) {
    msg("读取状态配置失败：" + (e && e.message ? e.message : e));
  }
});
