// インストール済みの Chrome をヘッドレスで起動し、DevTools Protocol で撮る最小クライアント（依存なし）。
// --screenshot フラグを使わないのは、ウィンドウ幅に下限があって 390px にできず、ページの高さも測れないため。
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

export async function launch() {
  const profile = await mkdtemp(join(tmpdir(), "pp-render-chrome-"));
  const proc = spawn(
    CHROME,
    ["--headless=new", "--hide-scrollbars", "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${profile}`],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const exited = new Promise((resolve) => proc.once("exit", resolve));
  const url = await new Promise((resolve, reject) => {
    let log = "";
    const timer = setTimeout(() => reject(new Error(`Chrome did not start:\n${log}`)), 30000);
    proc.once("error", reject);
    proc.stderr.on("data", (d) => {
      log += d;
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(log);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
  });

  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let nextId = 0;
  const waiting = new Map();
  const listeners = new Set();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id === undefined) return listeners.forEach((f) => f(msg));
    const { resolve, reject } = waiting.get(msg.id);
    waiting.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      waiting.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  const once = (method) =>
    new Promise((resolve) => {
      const f = (msg) => {
        if (msg.method !== method) return;
        listeners.delete(f);
        resolve(msg.params);
      };
      listeners.add(f);
    });

  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  await page("Page.enable");
  await page("Runtime.enable");
  const errors = [];
  listeners.add((msg) => {
    if (msg.method === "Runtime.exceptionThrown") errors.push(msg.params.exceptionDetails.exception?.description);
  });

  const evaluate = async (expression) =>
    (await page("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;

  return {
    /** url を幅 width で開き、内容の高さぴったりの PNG を out に書く。 */
    async shoot(url, out, width, scale) {
      const metrics = (height) =>
        page("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
      errors.length = 0;
      await metrics(600);
      const loaded = once("Page.loadEventFired");
      await page("Page.navigate", { url });
      await loaded;
      await evaluate(
        "document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))",
      );
      if (errors.length) throw new Error(`${url}: ${errors.join("\n")}`);
      const info = await evaluate(`(() => {
        const root = document.getElementById("root").firstElementChild;
        return {
          cards: document.querySelectorAll('[data-testid^="card-"]').length,
          height: Math.ceil(root.getBoundingClientRect().height),
          missing: [...document.querySelectorAll('[data-testid^="card-"]')]
            .filter((e) => e.getBoundingClientRect().height === 0).map((e) => e.dataset.testid.slice(5)),
          overflow: [...root.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > ${width} + 0.5).length,
        };
      })()`);
      await metrics(info.height);
      const { data } = await page("Page.captureScreenshot", { format: "png" });
      await writeFile(out, Buffer.from(data, "base64"));
      return info;
    },
    async close() {
      await send("Browser.close").catch(() => proc.kill());
      await exited;
      ws.close();
      await rm(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
