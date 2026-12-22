// 3.0：状态挂载的 GM 配置页（marks.html）。
import OBR from "../vendor/obr-sdk.js";
import {
  CH_MARKS_CHANGED, ID_MARKS, KEY_MARKS, PLUGIN_VERSION, esc, notify, onReady, writeRoomKey
} from "./common.js";
import { createWindow, closeSelf } from "./window.js";
import {
  MARKS_DIRECTIONS, MARKS_DIRECTION_LABELS, MARKS_LIMITS, defaultMarksConfig, marksConfigBytes,
  normalizeMarksConfig
} from "./marks-core.js?v=3.0.0";

const win = createWindow({ name: "marks" });
let role = "";
let cfg = defaultMarksConfig();
let resetArmed = false;
let resetTimer = 0;
let importMode = false;

const $ = function (id) { return document.getElementById(id); };
const sizeEl = $("mk-size"), opacityEl = $("mk-opacity"), strokeEl = $("mk-stroke");
const groupsEl = $("mk-groups"), labelsEl = $("mk-labels"), metaEl = $("mk-meta"), msgEl = $("mk-msg");
const roleEl = $("mk-role");

function setMsg(text) { if (msgEl) msgEl.textContent = text || ""; }
function isGM() { return role === "GM"; }
function paintRole() {
  if (!roleEl) return;
  roleEl.textContent = isGM() ? "城主 · 可编辑" : "只读 · 只有城主能保存";
  roleEl.className = "mk-role" + (isGM() ? " gm" : "");
  const ids = ["mk-save", "mk-add-group", "mk-add-label", "mk-sort", "mk-reset", "mk-import"];
  for (const id of ids) { const b = $(id); if (b) b.disabled = !isGM(); }
}

function paintGlobals() {
  if (sizeEl) sizeEl.value = String(cfg.textSize);
  if (opacityEl) opacityEl.value = String(Math.round(cfg.opacity * 100));
  if (strokeEl) strokeEl.value = String(cfg.stroke);
}

function updateMeta() {
  if (!metaEl) return;
  const n = cfg.labels.length, active = cfg.labels.filter(function (l) { return l.active; }).length;
  metaEl.textContent = n + " 个标签（启用 " + active + "）· " + (marksConfigBytes(cfg) / 1024).toFixed(1) + " KB";
}

function drawGroups() {
  if (!groupsEl) return;
  groupsEl.innerHTML = cfg.groups.map(function (g) {
    return '<div class="mk-group-row"><input type="text" maxlength="24" data-gid="' + esc(g.id) +
      '" value="' + esc(g.name) + '" aria-label="分组名称"><button class="mk-icon-btn" type="button" data-del-group="' +
      esc(g.id) + '" title="删除分组（标签移到第一组）">✕</button></div>';
  }).join("");
}

function drawLabels() {
  if (!labelsEl) return;
  const groups = cfg.groups.map(function (g) { return '<option value="' + esc(g.id) + '">' + esc(g.name) + "</option>"; }).join("");
  const dirs = MARKS_DIRECTIONS.map(function (d) {
    return '<option value="' + d + '">' + MARKS_DIRECTION_LABELS[d] + "</option>";
  }).join("");
  labelsEl.innerHTML = cfg.labels.map(function (l) {
    let gOpts = groups.replace('value="' + esc(l.group) + '"', 'value="' + esc(l.group) + '" selected');
    let dOpts = dirs.replace('value="' + esc(l.dir) + '"', 'value="' + esc(l.dir) + '" selected');
    return '<div class="mk-label-row" data-id="' + esc(l.id) + '">' +
      '<label class="mk-check"><input type="checkbox" data-field="active"' + (l.active ? " checked" : "") + ' aria-label="启用"></label>' +
      '<input class="mk-name" type="text" maxlength="24" data-field="name" value="' + esc(l.name) + '" aria-label="标签名称">' +
      '<select data-field="group" aria-label="分组">' + gOpts + "</select>" +
      '<select data-field="dir" aria-label="方向">' + dOpts + "</select>" +
      '<input class="mk-color" type="color" data-field="color" value="' + esc(l.color) + '" aria-label="文字颜色">' +
      '<button class="mk-icon-btn" type="button" data-del-label="' + esc(l.id) + '" title="删除标签">✕</button></div>';
  }).join("");
  updateMeta();
}

function redraw() {
  paintGlobals();
  drawGroups();
  drawLabels();
}

function syncGlobals() {
  if (sizeEl) cfg.textSize = Number(sizeEl.value) || 20;
  if (opacityEl) cfg.opacity = Math.max(0, Math.min(100, Number(opacityEl.value) || 0)) / 100;
  if (strokeEl) cfg.stroke = Number(strokeEl.value) || 0;
}

function uniqueId(prefix) {
  let id = prefix + Date.now().toString(36);
  while (cfg.groups.some(function (g) { return g.id === id; }) || cfg.labels.some(function (l) { return l.id === id; })) id += "x";
  return id;
}

[sizeEl, opacityEl, strokeEl].forEach(function (el) {
  if (!el) return;
  el.addEventListener("input", function () { syncGlobals(); updateMeta(); });
});

if (groupsEl) {
  groupsEl.addEventListener("input", function (ev) {
    const el = ev.target && ev.target.closest ? ev.target.closest("[data-gid]") : null;
    if (!el) return;
    const g = cfg.groups.filter(function (x) { return x.id === el.getAttribute("data-gid"); })[0];
    if (g) g.name = String(el.value || "").slice(0, 24);
    updateMeta();
  });
  groupsEl.addEventListener("click", function (ev) {
    const b = ev.target && ev.target.closest ? ev.target.closest("[data-del-group]") : null;
    if (!b) return;
    if (!isGM()) return;
    if (cfg.groups.length <= 1) { setMsg("至少保留一个分组"); return; }
    const id = b.getAttribute("data-del-group");
    cfg.groups = cfg.groups.filter(function (g) { return g.id !== id; });
    const fallback = cfg.groups[0].id;
    cfg.labels.forEach(function (l) { if (l.group === id) l.group = fallback; });
    drawGroups(); drawLabels(); setMsg("已删除分组；标签已移到第一组，保存后生效");
  });
}

if (labelsEl) {
  labelsEl.addEventListener("input", function (ev) {
    const row = ev.target && ev.target.closest ? ev.target.closest(".mk-label-row") : null;
    if (!row) return;
    const l = cfg.labels.filter(function (x) { return x.id === row.getAttribute("data-id"); })[0];
    if (!l) return;
    const field = ev.target.getAttribute("data-field");
    if (field === "active") l.active = !!ev.target.checked;
    else if (field === "name") l.name = String(ev.target.value || "").slice(0, 24);
    else if (field === "group") l.group = ev.target.value;
    else if (field === "dir") l.dir = ev.target.value;
    else if (field === "color") l.color = ev.target.value;
    updateMeta();
  });
  labelsEl.addEventListener("click", function (ev) {
    const b = ev.target && ev.target.closest ? ev.target.closest("[data-del-label]") : null;
    if (!b || !isGM()) return;
    const id = b.getAttribute("data-del-label");
    cfg.labels = cfg.labels.filter(function (l) { return l.id !== id; });
    drawLabels(); setMsg("已删除标签；保存后从已挂的 token 上清理");
  });
}

$("mk-add-label")?.addEventListener("click", function () {
  if (!isGM()) return;
  if (cfg.labels.length >= MARKS_LIMITS.labels) { setMsg("标签数量已达上限"); return; }
  cfg.labels.push({
    id: uniqueId("mark"), name: "新标签", group: cfg.groups[0].id,
    dir: "top", color: "#ffd166", active: true
  });
  drawLabels();
  setMsg("已添加标签：改好名称后点保存");
});
$("mk-add-group")?.addEventListener("click", function () {
  if (!isGM()) return;
  if (cfg.groups.length >= MARKS_LIMITS.groups) { setMsg("分组数量已达上限"); return; }
  cfg.groups.push({ id: uniqueId("g"), name: "新分组" });
  drawGroups(); drawLabels();
});
$("mk-sort")?.addEventListener("click", function () {
  if (!isGM()) return;
  cfg.labels.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), "zh-CN"); });
  drawLabels(); setMsg("已按名称排序，保存后生效");
});

async function readConfig() {
  let room = {}, scene = {};
  try { room = (await OBR.room.getMetadata()) || {}; } catch (e1) { room = {}; }
  try { scene = (await OBR.scene.getMetadata()) || {}; } catch (e2) { scene = {}; }
  const a = room[KEY_MARKS], b = scene[KEY_MARKS];
  const at = a && typeof a.updatedAt === "number" ? a.updatedAt : -1;
  const bt = b && typeof b.updatedAt === "number" ? b.updatedAt : -1;
  return normalizeMarksConfig(bt > at ? b : (a || b));
}

async function saveConfig() {
  if (!isGM()) { setMsg("只有城主能保存状态配置"); notify("只有城主能保存状态配置", "WARNING"); return; }
  syncGlobals();
  cfg = normalizeMarksConfig(cfg);
  if (!cfg.labels.length) { setMsg("至少保留一个有效标签（名称不能为空）"); return; }
  const payload = Object.assign({}, cfg, { updatedAt: Date.now() });
  const res = await writeRoomKey(KEY_MARKS, payload);
  if (!res.ok) {
    setMsg("保存失败：房间数据没有写进去（可能超过 16KB 或没有权限）");
    notify("状态配置保存失败：房间数据写入被拒", "ERROR");
    return;
  }
  if (res.store === "scene") setMsg("已保存到本场景（房间数据已满）；本场景生效");
  else setMsg("已保存：全房间生效");
  redraw();
  try { await OBR.broadcast.sendMessage(CH_MARKS_CHANGED, { at: Date.now() }, { destination: "LOCAL" }); } catch (e) { /* 忽略 */ }
}

$("mk-save")?.addEventListener("click", function () { void saveConfig().catch(function (e) { setMsg("保存失败：" + (e && e.message ? e.message : e)); }); });

$("mk-export")?.addEventListener("click", function () {
  syncGlobals();
  const data = Object.assign({}, normalizeMarksConfig(cfg), { updatedAt: Date.now() });
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = "4enext-marks-" + new Date().toISOString().slice(0, 10) + ".json";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  setMsg("已导出 JSON");
});

const fileEl = $("mk-file");
$("mk-import")?.addEventListener("click", function () { if (isGM() && fileEl) fileEl.click(); });
fileEl?.addEventListener("change", function () {
  const f = fileEl.files && fileEl.files[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = function () {
    try {
      const parsed = JSON.parse(String(reader.result || ""));
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.labels) || !Array.isArray(parsed.groups)) {
        setMsg("导入失败：不是状态配置 JSON（需要 labels / groups）");
        return;
      }
      cfg = normalizeMarksConfig(parsed);
      redraw();
      setMsg("已导入配置：检查后点「保存到房间」生效");
    } catch (e) {
      setMsg("导入失败：" + (e && e.message ? e.message : e));
    } finally { fileEl.value = ""; }
  };
  reader.readAsText(f);
});

$("mk-reset")?.addEventListener("click", function () {
  if (!isGM()) return;
  const btn = $("mk-reset");
  if (!resetArmed) {
    resetArmed = true;
    if (btn) { btn.textContent = "再点一次确认恢复"; btn.classList.add("armed"); }
    if (resetTimer) clearTimeout(resetTimer);
    resetTimer = setTimeout(function () {
      resetArmed = false; resetTimer = 0;
      if (btn) { btn.textContent = "恢复默认"; btn.classList.remove("armed"); }
    }, 5000);
    return;
  }
  resetArmed = false; if (resetTimer) clearTimeout(resetTimer); resetTimer = 0;
  if (btn) { btn.textContent = "恢复默认"; btn.classList.remove("armed"); }
  cfg = defaultMarksConfig();
  redraw();
  setMsg("已恢复默认配置：点「保存到房间」生效");
});

const closeEl = $("close");
if (closeEl) closeEl.addEventListener("click", function () { closeSelf(ID_MARKS, "marks"); });

onReady(async function () {
  try { role = await OBR.player.getRole(); } catch (e) { role = ""; }
  paintRole();
  try { cfg = await readConfig(); } catch (e2) { cfg = defaultMarksConfig(); }
  redraw();
  try {
    OBR.room.onMetadataChange(function () {
      if (document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName || "")) return;
      void readConfig().then(function (next) { cfg = next; redraw(); });
    });
  } catch (e3) { /* 忽略 */ }
  void PLUGIN_VERSION;
  void importMode;
  void win;
});
