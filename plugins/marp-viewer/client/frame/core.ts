// フレーム内で動くビューワー本体 (ページ内の JS)。デッキは postMessage で受け取る
export const CORE_SOURCE = String.raw`
var BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
var TOKEN = /__MARP_ASSET_(\d+)__/g;
var root = document.getElementById("root");
var statusBox = document.getElementById("status");
var deckStyle = document.getElementById("deck-css");
var deck = null, slots = [], index = 0, mode = "scroll", theme = {};
var cache = new Map(), chunks = {}, scriptRan = false, pinnedTop = null, reported = -1;

function send(message) { window.parent.postMessage(message, "*"); }

/* ---- アセット ---- */
function entryFor(asset) {
  var entry = cache.get(asset.key);
  if (entry) return entry;
  entry = { parts: [], received: 0, url: null, listeners: [], kind: asset.kind };
  entry.promise = new Promise(function (resolve, reject) { entry.resolve = resolve; entry.reject = reject; });
  entry.promise.catch(function () {});
  cache.set(asset.key, entry);
  send({ t: "asset", key: asset.key });
  return entry;
}
function requestUrl(asset) { return asset.error ? Promise.reject(new Error(asset.error)) : entryFor(asset).promise; }
function onAssetChunk(message) {
  var entry = cache.get(message.key);
  if (!entry || entry.url) return;
  // 0 番が再び来たら読み直し
  if (message.i === 0) { entry.parts = []; entry.received = 0; }
  var binary = atob(message.data), bytes = new Uint8Array(binary.length);
  for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  entry.parts.push(bytes);
  entry.received += bytes.length;
  var ratio = message.total ? entry.received / message.total : 0;
  entry.listeners.forEach(function (f) { f(ratio); });
  if (!message.done) return;
  var blob = new Blob(entry.parts, { type: message.mime });
  entry.parts = [];
  function finish(url) { entry.url = url; entry.resolve(url); entry.listeners = []; }
  // フォントは CSP が data: しか許さない
  if (entry.kind === "font") {
    var reader = new FileReader();
    reader.onload = function () { finish(reader.result); };
    reader.readAsDataURL(blob);
  } else finish(URL.createObjectURL(blob));
}
function onAssetError(message) {
  var entry = cache.get(message.key);
  if (!entry || entry.url) return;
  cache.delete(message.key);
  entry.reject(new Error(message.error));
}
function knownUrl(asset) { var entry = cache.get(asset.key); return (entry && entry.url) || BLANK; }
function fill(text) { return text.replace(TOKEN, function (m, n) { var a = deck.assets[+n]; return a ? knownUrl(a) : BLANK; }); }
function tokensIn(text) {
  var list = [], match;
  TOKEN.lastIndex = 0;
  while ((match = TOKEN.exec(text))) if (deck.assets[+match[1]]) list.push(deck.assets[+match[1]]);
  return list;
}

/* ---- スライド ---- */
function sanitize(content) {
  content.querySelectorAll("script,iframe,frame,object,embed,meta,link,base").forEach(function (el) { el.remove(); });
  content.querySelectorAll("*").forEach(function (el) {
    Array.from(el.attributes).forEach(function (attr) {
      var name = attr.name.toLowerCase();
      if (name.indexOf("on") === 0 || name === "autoplay" || name === "autofocus" || name === "srcset" || name === "srcdoc" || name === "formaction" || /^[\s\u0000-\u001f]*javascript:/i.test(attr.value)) el.removeAttribute(attr.name);
    });
  });
}
function missingBox(asset) {
  var box = document.createElement("span");
  box.className = "mv-missing";
  box.textContent = (asset.error || "読み込めません") + ": " + asset.path;
  return box;
}
// トークンを置き換えてから DOM に入れるので、おかしな URL への読み込みは起きない
function prepare(content) {
  var jobs = [];
  function job(el, run) { el.setAttribute("data-mv-job", String(jobs.push(run) - 1)); }
  content.querySelectorAll("video,audio").forEach(function (el) {
    var candidates = [];
    [el].concat(Array.from(el.querySelectorAll("source"))).forEach(function (node) {
      var found = tokensIn(node.getAttribute("src") || "");
      if (found.length) candidates.push(found[0]);
    });
    if (!candidates.length) { el.setAttribute("controls", ""); el.setAttribute("preload", "none"); return; }
    var asset = candidates.find(function (a) { return !a.error && el.canPlayType(a.mime); }) || candidates.find(function (a) { return !a.error; }) || candidates[0];
    el.removeAttribute("src");
    el.querySelectorAll("source").forEach(function (s) { s.remove(); });
    if (asset.error || !handlers[asset.kind]) { el.replaceWith(missingBox(asset)); return; }
    job(el, { asset: asset, handler: handlers[asset.kind] });
  });
  content.querySelectorAll("img").forEach(function (el) {
    var found = tokensIn(el.getAttribute("src") || "");
    if (!found.length) return;
    var asset = found[0];
    if (asset.error || !handlers[asset.kind]) { el.replaceWith(missingBox(asset)); return; }
    el.setAttribute("src", BLANK);
    job(el, { asset: asset, handler: handlers[asset.kind] });
  });
  var rest = [];
  content.querySelectorAll("*").forEach(function (el) {
    Array.from(el.attributes).forEach(function (attr) {
      var found = tokensIn(attr.value);
      if (!found.length) return;
      var mark = rest.push({ name: attr.name, value: attr.value, assets: found }) - 1;
      el.setAttribute("data-mv-attr-" + mark, "");
      el.setAttribute(attr.name, attr.value.replace(TOKEN, function () { return BLANK; }));
    });
  });
  return { jobs: jobs, rest: rest };
}
function mount(slot) {
  if (slot.mounted) return;
  slot.mounted = true;
  var template = document.createElement("template");
  template.innerHTML = slot.html;
  sanitize(template.content);
  var plan = prepare(template.content);
  var box = document.createElement("div");
  box.className = "marpit";
  box.innerHTML = template.innerHTML;
  slot.el.appendChild(box);
  var generation = deck;
  plan.rest.forEach(function (item, mark) {
    var el = box.querySelector("[data-mv-attr-" + mark + "]");
    if (!el) return;
    function apply() { if (generation === deck) el.setAttribute(item.name, fill(item.value)); }
    apply();
    item.assets.forEach(function (asset) { requestUrl(asset).then(apply, function () {}); });
  });
  box.querySelectorAll("[data-mv-job]").forEach(function (el) {
    var item = plan.jobs[+el.getAttribute("data-mv-job")], listeners = [];
    slot.unmounts.push(item.handler.mount(el, {
      asset: item.asset,
      theme: theme,
      mountPlayer: mountPlayer,
      onProgress: function (f) { listeners.push(f); },
      requestUrl: function () {
        var entry = entryFor(item.asset);
        if (!entry.url) listeners.forEach(function (f) { if (entry.listeners.indexOf(f) < 0) entry.listeners.push(f); });
        return entry.promise;
      },
    }));
  });
}

var near = new IntersectionObserver(function (entries) {
  entries.forEach(function (e) { if (e.isIntersecting && e.target.slot_) mount(e.target.slot_); });
}, { root: root, rootMargin: "100% 0px" });
var visible = new IntersectionObserver(function (entries) {
  entries.forEach(function (e) {
    if (!e.isIntersecting) e.target.querySelectorAll("video,audio").forEach(function (m) { m.pause(); });
  });
}, { root: root });

/* ---- 位置とレイアウト ---- */
function padding() { return parseFloat(getComputedStyle(root).paddingTop) || 0; }
function anchor() {
  var slot = slots[index];
  if (!slot || mode !== "scroll") return { index: index, offset: 0 };
  return { index: index, offset: (root.scrollTop - (slot.el.offsetTop - padding())) / (slot.el.offsetHeight || 1) };
}
function report() {
  if (index !== reported) { reported = index; send({ t: "current", index: index }); }
}
function fitSingle() {
  var pad = padding() * 2, w = root.clientWidth - pad, h = root.clientHeight - pad;
  slots.forEach(function (slot) { slot.el.style.width = mode === "single" ? Math.max(0, Math.min(w, h * slot.ratio)) + "px" : ""; });
}
function show(i, offset) {
  if (!slots.length) return;
  index = Math.max(0, Math.min(slots.length - 1, i));
  if (mode === "single") {
    slots.forEach(function (slot, n) { slot.el.classList.toggle("current", n === index); });
    [index, index + 1, index - 1].forEach(function (n) { if (slots[n]) mount(slots[n]); });
  } else {
    var slot = slots[index];
    mount(slot);
    root.scrollTop = slot.el.offsetTop - padding() + (offset || 0) * slot.el.offsetHeight;
    // 末尾付近は一番上まで送れないので、利用者が動かすまで指定の番号を保つ
    pinnedTop = root.scrollTop;
  }
  report();
}
function setMode(next) {
  if (next === mode) return;
  var i = index;
  mode = next;
  root.className = mode;
  fitSingle();
  show(i, 0);
}
var scrollQueued = false;
root.addEventListener("scroll", function () {
  if (scrollQueued || mode !== "scroll") return;
  scrollQueued = true;
  requestAnimationFrame(function () {
    scrollQueued = false;
    if (mode !== "scroll" || (pinnedTop !== null && Math.abs(root.scrollTop - pinnedTop) < 2)) return;
    pinnedTop = null;
    var top = root.scrollTop, bottom = top + root.clientHeight, best = 0, bestSize = -1;
    for (var n = 0; n < slots.length; n++) {
      var el = slots[n].el, size = Math.min(bottom, el.offsetTop + el.offsetHeight) - Math.max(top, el.offsetTop);
      if (size > bestSize + 1) { best = n; bestSize = size; }
      if (el.offsetTop > bottom) break;
    }
    index = best;
    report();
  });
});
var lastSize = "";
new ResizeObserver(function () {
  var size = root.clientWidth + "x" + root.clientHeight;
  if (size === lastSize) return;
  lastSize = size;
  fitSingle();
  if (slots.length) show(index, 0);
}).observe(root);

function applyCss() { deckStyle.textContent = fill(deck.css); }
function render(next) {
  var at = anchor();
  slots.forEach(function (slot) {
    slot.unmounts.forEach(function (f) { if (f) f(); });
    near.unobserve(slot.el);
    visible.unobserve(slot.el);
  });
  var keys = new Set(next.assets.map(function (a) { return a.key; }));
  cache.forEach(function (entry, key) {
    if (keys.has(key)) return;
    if (entry.url && entry.url.indexOf("blob:") === 0) URL.revokeObjectURL(entry.url);
    cache.delete(key);
  });
  deck = next;
  applyCss();
  var current = deck;
  tokensIn(deck.css).forEach(function (asset) {
    requestUrl(asset).then(function () { if (current === deck) applyCss(); }, function () {});
  });
  root.textContent = "";
  slots = deck.slides.map(function (html, n) {
    var view = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(html);
    var w = view ? +view[1] : 1280, h = view ? +view[2] : 720;
    var el = document.createElement("div");
    el.className = "slot";
    el.style.aspectRatio = w + " / " + h;
    el.setAttribute("data-slide", String(n + 1));
    var slot = { el: el, html: html, ratio: w / h, mounted: false, unmounts: [] };
    el.slot_ = slot;
    root.appendChild(el);
    return slot;
  });
  statusBox.textContent = slots.length ? "" : "スライドがありません";
  fitSingle();
  reported = -1;
  show(at.index, at.offset);
  slots.forEach(function (slot) { near.observe(slot.el); visible.observe(slot.el); });
  if (!scriptRan && deck.script) {
    scriptRan = true;
    var script = document.createElement("script");
    script.textContent = deck.script;
    document.body.appendChild(script);
  }
}

var pendingGoto = null;
function handle(message) {
  if (!message || typeof message !== "object") return;
  if (message.t === "chunk") {
    var parts = chunks[message.id] || (chunks[message.id] = []);
    parts[message.i] = message.data;
    if (parts.filter(function (p) { return p !== undefined; }).length === message.n) {
      delete chunks[message.id];
      handle(JSON.parse(parts.join("")));
    }
  } else if (message.t === "deck") {
    render(message);
    if (pendingGoto !== null) { show(pendingGoto, 0); pendingGoto = null; }
  } else if (message.t === "goto") {
    if (deck) show(message.index, 0); else pendingGoto = message.index;
  } else if (message.t === "mode") {
    setMode(message.mode);
  } else if (message.t === "theme") {
    theme = message.colors;
    Object.keys(theme).forEach(function (k) { document.documentElement.style.setProperty("--mv-" + k, theme[k]); });
  } else if (message.t === "asset") onAssetChunk(message);
  else if (message.t === "assetError") onAssetError(message);
}
window.addEventListener("message", function (event) { handle(event.data); });
document.addEventListener("click", function (event) {
  if (event.target.closest && event.target.closest("a")) event.preventDefault();
});
document.addEventListener("keydown", function (event) {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.target.closest && event.target.closest("video,audio,button,input,textarea")) return;
  var single = mode === "single", key = event.key, next = null;
  if (key === "ArrowRight" || (single && (key === "ArrowDown" || key === "PageDown" || (key === " " && !event.shiftKey)))) next = index + 1;
  else if (key === "ArrowLeft" || (single && (key === "ArrowUp" || key === "PageUp" || key === " "))) next = index - 1;
  else if (key === "Home") next = 0;
  else if (key === "End") next = slots.length - 1;
  if (next === null) return;
  event.preventDefault();
  show(next, 0);
});
send({ t: "ready" });
`;
