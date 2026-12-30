// 実物のページ文字列を、Paseo の HtmlFrame と同じ条件 (sandbox="allow-scripts" + CSP) の
// iframe に入れてヘッドレス Chrome で撮る。ホスト側は client/ と server/ の実物を使う。
// 使い方 (プラグインのフォルダで): node scripts/render/shoot.mjs <workspace> <deck> [--out <dir>]
//   [--width 960] [--height 600] [--slides 1,5] [--scroll] [--play] [--rerender]
// 出力先の既定は /tmp/marp-viewer-shots。Chrome の場所は CHROME で変えられる。
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createAssetLoader } from "../../client/assetLoader.ts";
import { PAGE_HTML } from "../../client/frame/page.ts";
import { postToFrame } from "../../client/transport.ts";
import { readAssetChunk } from "../../server/assets.ts";
import { renderDeck } from "../../server/render.ts";

const args = process.argv.slice(2);
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const [workspace, deckPath] = args;
if (!deckPath) throw new Error("usage: shoot.mjs <workspace> <deck> [options]");
const out = flag("--out", "/tmp/marp-viewer-shots");
const width = Number(flag("--width", 960));
const height = Number(flag("--height", 600));
const slides = String(flag("--slides", "1")).split(",").map(Number);
const name = basename(deckPath, ".md");

const deck = await renderDeck(workspace, deckPath);
if (!deck.ok) throw new Error(deck.error);

const sources = deck.remoteOrigins.join(" ");
const csp =
  `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: ${sources}; style-src 'unsafe-inline' ${sources}; ` +
  `img-src data: blob: ${sources}; font-src data: ${sources}; media-src data: blob: ${sources}; connect-src 'none'`;
const page = PAGE_HTML.replace("<head>", `<head>\n<meta http-equiv="Content-Security-Policy" content="${csp}">`);

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const profile = await mkdtemp(join(tmpdir(), "mv-chrome-"));
const chrome = spawn(
  CHROME,
  ["--headless=new", "--hide-scrollbars", "--no-first-run", "--remote-debugging-port=0", "--disable-features=IsolateSandboxedIframes", "--mute-audio", `--user-data-dir=${profile}`],
  { stdio: ["ignore", "ignore", "pipe"] },
);
const exited = new Promise((resolve) => chrome.once("exit", resolve));
const url = await new Promise((resolve, reject) => {
  let log = "";
  const timer = setTimeout(() => reject(new Error(`Chrome did not start:\n${log}`)), 30000);
  chrome.stderr.on("data", (d) => {
    log += d;
    const m = /DevTools listening on (ws:\/\/\S+)/.exec(log);
    if (m) {
      clearTimeout(timer);
      resolve(m[1]);
    }
  });
});
const ws = new WebSocket(url);
await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
let nextId = 0;
const waiting = new Map();
const logs = [];
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id === undefined) {
    if (msg.method === "Runtime.exceptionThrown") logs.push(msg.params.exceptionDetails.exception?.description);
    if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") logs.push(msg.params.entry.text);
    return;
  }
  const { resolve, reject } = waiting.get(msg.id);
  waiting.delete(msg.id);
  msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
};
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    waiting.set(++nextId, { resolve, reject });
    ws.send(JSON.stringify({ id: nextId, method, params, sessionId }));
  });
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const cdp = (method, params) => send(method, params, sessionId);
const evaluate = async (expression, contextId, userGesture = false) => {
  const r = await cdp("Runtime.evaluate", { expression, contextId, userGesture, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
  return r.result.value;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const received = [];
let failed = false;
try {
  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Log.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await evaluate(`
    window.__inbox = [];
    addEventListener("message", (e) => __inbox.push(e.data));
    document.body.style.margin = "0";
    const f = document.createElement("iframe");
    f.sandbox = "allow-scripts";
    f.style.cssText = "border:0;width:100vw;height:100vh;display:block";
    f.srcdoc = ${JSON.stringify(page)};
    document.body.appendChild(f);
  `);

  // postToFrame は同期に呼ばれるので、順番を保って CDP で流す
  let chain = Promise.resolve();
  const frame = { postMessage: (m) => (chain = chain.then(() => evaluate(`document.querySelector("iframe").contentWindow.postMessage(${JSON.stringify(m)}, "*")`))) };
  const post = (m) => postToFrame(frame, m);
  let reading = 0;
  const loader = createAssetLoader(async (path, offset) => {
    reading++;
    try {
      return await readAssetChunk(workspace, path, offset);
    } finally {
      reading--;
    }
  }, post);
  let current = -1;
  const sendDeck = () => post({ t: "deck", css: deck.css, script: deck.script, slides: deck.slides.map((s) => s.html), assets: deck.assets });
  const pump = async () => {
    for (const m of await evaluate("__inbox.splice(0)")) {
      received.push(m.t);
      if (m.t === "ready") {
        post({ t: "theme", colors: { surface0: "#181b1a", surface1: "#1e2120", muted: "#a1a5a4" } });
        post({ t: "mode", mode: args.includes("--scroll") ? "scroll" : "single" });
        sendDeck();
      } else if (m.t === "asset") {
        const asset = deck.assets.find((a) => a.key === m.key);
        if (asset) loader.request(asset);
      } else if (m.t === "current") current = m.index;
    }
    await chain;
  };
  const settle = async () => {
    for (let quiet = 0, i = 0; quiet < 6 && i < 200; i++) {
      const before = received.length;
      await pump();
      quiet = received.length === before && !reading ? quiet + 1 : 0;
      await sleep(100);
    }
  };
  await settle();
  const { frameTree } = await cdp("Page.getFrameTree");
  const world = (await cdp("Page.createIsolatedWorld", { frameId: frameTree.childFrames[0].frame.id })).executionContextId;
  const inFrame = (expression, gesture) => evaluate(expression, world, gesture);

  await mkdir(out, { recursive: true });
  for (const n of slides) {
    post({ t: "goto", index: n - 1 });
    await settle();
    await inFrame(`Promise.all([...document.images].map((i) => i.decode().catch(() => {}))).then(() => true)`);
    await sleep(300);
    if (args.includes("--play")) {
      const before = await inFrame(`[...document.querySelectorAll(".current video, .current audio")].map((m) => [m.tagName, !!m.src, m.paused, m.autoplay])`);
      console.log("before:", JSON.stringify(before));
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      await writeFile(join(out, `${name}-${n}-before.png`), Buffer.from(shot.data, "base64"));
      await inFrame(`document.querySelectorAll(".current .mv-player button").forEach((b) => b.click())`, true);
      await settle();
      await sleep(1500);
      console.log("after:", JSON.stringify(await inFrame(`[...document.querySelectorAll(".current video, .current audio")].map((m) => ({ tag: m.tagName, blob: m.src.startsWith("blob:"), t: +m.currentTime.toFixed(2), duration: +m.duration.toFixed(2), paused: m.paused, error: m.error?.message ?? null }))`)));
    }
    const shot = await cdp("Page.captureScreenshot", { format: "png" });
    const file = join(out, `${name}-${n}${args.includes("--scroll") ? "-scroll" : ""}${width < 600 ? "-compact" : ""}.png`);
    await writeFile(file, Buffer.from(shot.data, "base64"));
    const info = await inFrame(`({
      slots: document.querySelectorAll(".slot").length,
      mounted: [...document.querySelectorAll(".slot")].filter((s) => s.firstChild).length,
      broken: [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src.slice(0, 80)),
      missing: [...document.querySelectorAll(".mv-missing")].map((e) => e.textContent),
      tokens: document.documentElement.outerHTML.split("__MARP_ASSET_").length - 1 - document.querySelector("script").textContent.split("__MARP_ASSET_").length + 1,
    })`);
    console.log(file, `current=${current + 1}`, JSON.stringify(info));
    if (args.includes("--rerender")) {
      // デッキを送り直しても見ていた位置が変わらないこと
      const at = () => inFrame(`(() => { const r = document.getElementById("root"); return [Math.round(r.scrollTop), document.querySelector(".slot.current")?.dataset.slide ?? null]; })()`);
      await inFrame(`document.getElementById("root").scrollTop += 37`);
      await settle();
      const before = await at();
      sendDeck();
      await settle();
      console.log("rerender:", JSON.stringify(before), "->", JSON.stringify(await at()), `current=${current + 1}`);
    }
    if (args.includes("--play")) {
      // 次のスライドへ移ると止まる
      post({ t: "goto", index: n });
      await settle();
      console.log("after leaving, playing:", await inFrame(`[...document.querySelectorAll("video,audio")].filter((m) => !m.paused).length`));
    }
  }
  if (received.includes("xss")) throw new Error("デッキ内のスクリプトが実行されました");
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  if (logs.length) console.log("console errors:\n" + [...new Set(logs)].join("\n"));
  await send("Browser.close").catch(() => chrome.kill());
  await exited;
  ws.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  process.exitCode = failed ? 1 : 0;
}
