import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readAssetChunk, ASSET_CHUNK_BYTES } from "../server/assets.ts";
import { listDecks } from "../server/decks.ts";
import { resolveInside } from "../server/paths.ts";
import { renderDeck } from "../server/render.ts";
import { watchStamps } from "../server/watch.ts";

const base = await mkdtemp(join(tmpdir(), "marp-viewer-test-"));
const root = join(base, "ws");
try {
  await mkdir(join(root, "sub", "themes"), { recursive: true });
  await mkdir(join(root, ".vscode"));
  await mkdir(join(root, "node_modules"));
  await writeFile(join(base, "secret.png"), "x");
  await writeFile(join(root, ".env"), "SECRET=1");
  await writeFile(join(root, "big.png"), Buffer.alloc(ASSET_CHUNK_BYTES + 10, 7));
  await symlink(join(base, "secret.png"), join(root, "out.png"));
  await symlink(join(root, ".env"), join(root, "env.png"));
  await symlink(join(root, "big.png"), join(root, "in.png"));
  await writeFile(join(root, "sub", "themes", "t.css"), "/* @theme mine */\n@import 'default';\nsection{background:url(bg.png)}");
  await writeFile(join(root, "sub", "themes", "broken.css"), "section{}");
  await writeFile(join(root, ".vscode", "settings.json"), '{ "markdown.marp.themes": ["./sub/themes/t.css", "../x.css",], }');
  await writeFile(
    join(root, "sub", "deck.md"),
    "---\nmarp: true\ntheme: mine\n---\n\n# One\n\n![](../big.png)![](../out.png)![](../../secret.png)![](none.png)\n\n---\n\n## Two\n<script>alert(1)</script>\n",
  );
  await writeFile(join(root, "sub", "typo.md"), "---\nmarp: true\ntheme: nothing\n---\n# x\n");
  await writeFile(join(root, "node_modules", "d.md"), "---\nmarp: true\n---\n");
  await writeFile(join(root, "plain.md"), "# no");

  // パスの封じ込め
  assert.equal((await resolveInside(root, "../secret.png")).ok, false);
  assert.equal((await resolveInside(root, join(base, "secret.png"))).ok, false);
  assert.equal((await resolveInside(root, "out.png")).ok, false);
  assert.equal((await resolveInside(root, "in.png")).ok, true);
  const abs = await resolveInside(root, join(root, "sub", "deck.md"));
  assert.equal(abs.ok && abs.file.rel, "sub/deck.md");
  const missing = await resolveInside(root, "nope.png");
  assert.equal(!missing.ok && missing.reason, "missing");

  const first = await readAssetChunk(root, "big.png", 0);
  assert.equal(first.ok && first.nextOffset, ASSET_CHUNK_BYTES);
  const rest = await readAssetChunk(root, "big.png", ASSET_CHUNK_BYTES);
  assert.equal(rest.ok && Buffer.from(rest.base64, "base64").length, 10);
  assert.equal(rest.ok && rest.nextOffset, null);
  for (const path of [".env", "env.png", "out.png", "../secret.png"]) assert.equal((await readAssetChunk(root, path, 0)).ok, false, path);

  assert.deepEqual((await listDecks(root)).decks.map((d) => [d.path, d.title]), [["sub/deck.md", "One"], ["sub/typo.md", "x"]]);

  const deck = await renderDeck(root, "sub/deck.md");
  assert.ok(deck.ok);
  assert.equal(deck.slides.length, 2);
  assert.deepEqual(deck.slides.map((s) => [s.line, s.title]), [[6, "One"], [12, "Two"]]);
  assert.ok(deck.script.length > 1000);
  assert.ok(!deck.slides[1]!.html.includes(deck.script.slice(0, 40)));
  const byPath = new Map(deck.assets.map((a) => [a.path, a.error ?? "ok"]));
  assert.equal(byPath.get("big.png"), "ok");
  assert.match(byPath.get("../out.png")!, /外/);
  assert.match(byPath.get("../../secret.png")!, /外/);
  assert.match(byPath.get("sub/none.png") ?? byPath.get("none.png")!, /見つかりません/);
  assert.ok(deck.warnings.some((w) => w.includes("broken.css")), "壊れたテーマは警告");
  assert.ok(deck.warnings.some((w) => w.includes("x.css")), "ワークスペース外のテーマは警告");
  assert.ok(deck.stamps?.has(join(root, "sub", "deck.md")));

  const typo = await renderDeck(root, "sub/typo.md");
  assert.ok(typo.ok && typo.warnings.some((w) => w.includes("nothing")));
  assert.equal((await renderDeck(root, "../secret.png")).ok, false);
  // 描画後の変更は、監視開始が後でも一度だけ通知される
  let changes = 0;
  await writeFile(join(root, "sub", "typo.md"), "---\nmarp: true\n---\n# changed\n");
  const stop = watchStamps(() => typo.stamps, () => changes++);
  await new Promise((resolve) => setTimeout(resolve, 1700));
  stop();
  assert.equal(changes, 1);
  console.log("server.test: ok");
} finally {
  await rm(base, { recursive: true, force: true });
}
