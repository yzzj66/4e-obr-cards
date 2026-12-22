/* 4eNEXT to owlbear · background 分段：日志环形缓冲 / 通知 / 失败上报（由 dev/build-background.mjs 按文件名顺序拼接；不要直接加载本段） */
/* ---- 1. 日志 / 通知 / 失败上报（成功不打扰，失败必可见） ---- */
/* v3.0：最近 200 条环形日志（不写房间 / 不写本机，设置页需要时通过 CH_DIAG_GET 取）。 */
var LOG_RING = [];
var LOG_RING_MAX = 200;
function pageLog(kind, text) {
  var now = Date.now();
  var iso = new Date(now).toISOString();
  var line = "[" + iso.slice(11, 19) + "] " + text;
  try {
    LOG_RING.push({ ts: now, iso: iso, level: String(kind || "info"), msg: String(text == null ? "" : text) });
    if (LOG_RING.length > LOG_RING_MAX) LOG_RING.splice(0, LOG_RING.length - LOG_RING_MAX);
  } catch (eRing) { /* 忽略 */ }
  try {
    var box = document.getElementById("diag-log");
    if (box) {
      var li = document.createElement("li");
      li.className = "k-" + kind;
      li.textContent = line;
      box.appendChild(li);
    }
    var state = document.getElementById("diag-state");
    if (state) {
      if (kind === "err") {
        state.className = "bad";
        state.textContent = "最新错误：" + text;
      } else if (kind === "ok" && state.className !== "bad") {
        state.className = "good";
        state.textContent = "运行中：" + text;
      }
    }
  } catch (e) {  }
  try {
    if (kind === "err") console.error("[4enext]", line);
    else console.log("[4enext]", line);
  } catch (e) {  }
}

function diagNotifyEnabled() {
  try { return localStorage.getItem("4enext/diag") !== "0"; } catch (e) { return true; }
}

function notify(msg, variant) {
  if (variant !== "ERROR" && variant !== "WARNING") {
    pageLog("info", msg);
    return null;
  }
  try {
    return OBR.notification.show(msg, variant);
  } catch (e) {
    pageLog("err", "OBR.notification.show 失败：" + (e && e.message ? e.message : e));
    return null;
  }
}

function errText(e) {
  if (!e) return "未知错误";
  if (typeof e === "string") return e;
  if (e.message) return e.message;
  if (e.reason) return e.reason;
  try { return JSON.stringify(e); } catch (e2) { return String(e); }
}

var seenErrors = {};
function stepFail(where, e) {
  var msg = where + " —— " + errText(e);
  pageLog("err", msg);
  if (seenErrors[msg]) return;
  seenErrors[msg] = true;
  notify("4E插件出错：" + msg, "ERROR");
}

function stepOk(text) { pageLog("ok", text); }

function attempt(where, fn) {
  try {
    var r = fn();
    if (r && typeof r.then === "function") {
      return r.then(function () { stepOk(where + " ✓"); return true; }, function (e) { stepFail(where, e); return false; });
    }
    stepOk(where + " ✓");
    return Promise.resolve(true);
  } catch (e) {
    stepFail(where, e);
    return Promise.resolve(false);
  }
}
