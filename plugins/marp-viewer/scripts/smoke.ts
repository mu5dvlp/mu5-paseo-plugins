// 使い方: node --experimental-strip-types scripts/smoke.ts <workspace> <deck>...
import { renderDeck } from "../server/render.ts";
import { listDecks } from "../server/decks.ts";

const [root, ...decks] = process.argv.slice(2);
if (!root) throw new Error("usage: smoke.ts <workspace> [deck...]");
console.log("decks:", (await listDecks(root)).decks.map((d) => `${d.path} (${d.title})`));
for (const path of decks) {
  const started = Date.now();
  const deck = await renderDeck(root, path);
  if (!deck.ok) {
    console.log(path, "ERROR", deck.error);
    process.exitCode = 1;
    continue;
  }
  console.log(`\n${path}: ${deck.slides.length} slides, ${Date.now() - started} ms, ${JSON.stringify(deck).length} bytes`);
  console.log("  assets:", deck.assets.length, `${(deck.assets.reduce((n, a) => n + a.size, 0) / 1e6).toFixed(1)} MB`);
  console.log("  unresolved:", deck.assets.filter((a) => a.error).map((a) => `${a.path}: ${a.error}`));
  console.log("  warnings:", deck.warnings);
  console.log("  remoteOrigins:", deck.remoteOrigins);
  console.log("  first lines:", deck.slides.slice(0, 5).map((s) => `${s.line} ${s.title}`));
}
