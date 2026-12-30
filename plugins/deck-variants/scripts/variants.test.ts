import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ratioFrom, SequenceMatcher } from "../server/difflib.ts";
import { entryLabels } from "../server/diff.ts";
import { buildSplit } from "../server/split.ts";
import { buildItems, changeStarts } from "../client/splitItems.ts";
import { buildTree, descendants, filterRows, lineage } from "../client/tree.ts";
import { locate } from "../server/files.ts";
import { blobSha, diffVariant, listVariants, splitVariant, syncCommandFor } from "../server/repo.ts";
import { signature, watchTargets, watchWorkspace } from "../server/watch.ts";
import { parseSlides, splitLines, splitMarker } from "../server/slides.ts";

const temps: string[] = [];
function put(root: string, path: string, text: string) {
  mkdirSync(join(root, dirname(path)), { recursive: true });
  writeFileSync(join(root, path), text);
}
function repo(files: Record<string, string>): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "deck-variants-test-")));
  temps.push(root);
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, ".variants"));
  for (const [path, text] of Object.entries(files)) put(root, path, text);
  return root;
}

const deck = (...slides: string[]) => `---\nmarp: true\n---\n\n${slides.join("\n\n---\n\n")}\n`;
const mark = (text: string, base: string, sha: string) => {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  return text.replace(`marp: true${eol}`, `marp: true${eol}variant-of: ${base}@${sha}  # 自動管理${eol}`);
};

async function diff(root: string, name: string, mode: "overrides" | "pending" = "overrides") {
  const result = await diffVariant(root, name, mode);
  assert.ok(result.ok, JSON.stringify(result));
  return result;
}
async function nodes(root: string) {
  const result = await listVariants(root);
  assert.ok(result.ok);
  return result.nodes;
}
const list = async (root: string) => (await nodes(root)).filter((n) => n.kind === "variant");
/** 本家と同じ内容のまま同期済みになるバリアントを、スナップショット付きで置く。 */
function variantFiles(path: string, base: string, content: string): Record<string, string> {
  const dir = dirname(path) === "." ? "" : `${dirname(path)}/`;
  return {
    [path]: mark(content, base, blobSha(content)),
    [`${dir}.variants/${path.slice(dir.length)}.base`]: content,
  };
}
async function split(root: string, name: string, mode: "overrides" | "pending" = "overrides") {
  const result = await splitVariant(root, name, mode);
  assert.ok(result.ok, JSON.stringify(result));
  return result.rows;
}
type Rows = Awaited<ReturnType<typeof split>>;
/** 片側の行を順に並べる。左の同じ行は右の本文を使う。 */
const sideOf = (rows: Rows, side: "left" | "right") =>
  rows.flatMap((r) => (r.kind === "line" && r[side] ? [{ n: r[side].n, text: r[side].text ?? r.right!.text! }] : []));
const splitCopies = (rows: Rows) =>
  buildItems(rows, { expanded: new Set(), showAll: true, unified: false }).flatMap((i) => (i.type === "split" && i.copy ? [i.copy] : []));
/** 上下表示でボタンが付く行の [符号, 行の本文, コピーする本文]。 */
const unifiedCopies = (rows: Rows) =>
  buildItems(rows, { expanded: new Set(), showAll: true, unified: true }).flatMap((i) =>
    i.type === "unified" && i.copy !== undefined ? [[i.line.sign, i.line.text, i.copy]] : [],
  );
function assertFile(rows: Rows, side: "left" | "right", text: string) {
  const got = sideOf(rows, side);
  assert.deepEqual(got.map((l) => l.text), splitLines(text));
  assert.deepEqual(got.map((l) => l.n), got.map((_, i) => i + 1));
}
const until = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(check(), "時間内に通知されない");
};

const tests: Record<string, () => void | Promise<void>> = {
  "コピーは変更のかたまりごとに片側の行だけ": () => {
    const changed = (n: number, left: string, right: string) =>
      ({ kind: "line", change: "changed", left: { n, text: left }, right: { n, text: right } }) as const;
    const same = { kind: "line", change: "equal", left: { n: 4 }, right: { n: 4, text: "same" } } as const;
    // 変更の中の空行と字下げは残し、末尾の空行は落とす
    const rows: Rows = [
      changed(1, "- 旧 1", "- 新 1"),
      changed(2, "", ""),
      changed(3, "  字下げ", "  字下げ 2"),
      same,
      changed(5, "old", "new"),
      changed(6, "", ""),
    ];
    assert.deepEqual(splitCopies(rows), [
      { left: "- 旧 1\n\n  字下げ", right: "- 新 1\n\n  字下げ 2" },
      { left: "old", right: "new" },
    ]);
    assert.deepEqual(unifiedCopies(rows), [
      ["del", "- 旧 1", "- 旧 1\n\n  字下げ"],
      ["add", "- 新 1", "- 新 1\n\n  字下げ 2"],
      ["del", "old", "old"],
      ["add", "new", "new"],
    ]);
  },
  "片側だけのかたまりは、その側だけコピーする": () => {
    const rows = buildSplit(
      { content: "# t\n\nold only\nkeep\n", markerLine: null },
      { content: "# t\n\nkeep\nnew only\n", markerLine: null },
    );
    assert.deepEqual(splitCopies(rows), [{ left: "old only" }, { right: "new only" }]);
    assert.deepEqual(unifiedCopies(rows), [
      ["del", "old only", "old only"],
      ["add", "new only", "new only"],
    ]);
  },
  "コピーのボタンは、その側の行が最初にある行に置く": () => {
    const rows: Rows = [
      { kind: "line", change: "changed", right: { n: 1, text: "a" } },
      { kind: "line", change: "changed", left: { n: 1, text: "b" }, right: { n: 2, text: "c" } },
      { kind: "line", change: "marker", right: { n: 3, text: "variant-of: x" } },
      { kind: "line", change: "changed", left: { n: 2, text: "d" } },
    ];
    const items = buildItems(rows, { expanded: new Set(), showAll: true, unified: false });
    assert.deepEqual(
      items.map((i) => i.type === "split" && i.copy),
      [{ right: "a\nc" }, { left: "b" }, undefined, { left: "d" }],
    );
  },
  "コピーのかたまりはスライドの見出しで切れる": () => {
    const rows: Rows = [
      { kind: "slide", change: "changed" },
      { kind: "line", change: "changed", left: { n: 1, text: "a" }, right: { n: 1, text: "b" } },
      { kind: "slide", change: "changed" },
      { kind: "line", change: "changed", left: { n: 2, text: "c" }, right: { n: 2, text: "d" } },
    ];
    assert.deepEqual(splitCopies(rows), [
      { left: "a", right: "b" },
      { left: "c", right: "d" },
    ]);
    assert.deepEqual(
      unifiedCopies(rows).map(([, , copy]) => copy),
      ["a", "b", "c", "d"],
    );
  },
  "空白しかない側にはコピーのボタンを置かない": () => {
    const rows: Rows = [
      { kind: "line", change: "changed", left: { n: 1, text: "" }, right: { n: 1, text: "x" } },
      { kind: "line", change: "changed", left: { n: 2, text: "  " }, right: { n: 2, text: "" } },
    ];
    assert.deepEqual(splitCopies(rows), [{ right: "x" }]);
    assert.deepEqual(unifiedCopies(rows), [["add", "x", "x"]]);
  },
  "コピーする本文に CR を残さない": () => {
    const rows = buildSplit({ content: "# t\r\na\r\nb\r\n", markerLine: null }, { content: "# t\r\nc\r\nd\r\n", markerLine: null });
    assert.deepEqual(splitCopies(rows), [{ left: "a\nb", right: "c\nd" }]);
    const raw: Rows = [{ kind: "line", change: "changed", left: { n: 1, text: "e\r" } }];
    assert.deepEqual(splitCopies(raw), [{ left: "e" }]);
  },
  "SequenceMatcher は Python と同じ結果": () => {
    const m = new SequenceMatcher(Array.from("qabxcd"), Array.from("abycdf"));
    assert.deepEqual(m.getOpcodes(), [
      ["delete", 0, 1, 0, 0],
      ["equal", 1, 3, 0, 2],
      ["replace", 3, 4, 2, 3],
      ["equal", 4, 6, 3, 5],
      ["insert", 6, 6, 5, 6],
    ]);
    assert.equal(new SequenceMatcher(Array.from("abcd"), Array.from("bcde")).ratio(), 0.75);
    assert.equal(new SequenceMatcher([], []).ratio(), 1);
    assert.equal(ratioFrom(Array.from("abcd"), Array.from("dcba"), 0.5), 0);
    assert.equal(ratioFrom(Array.from("abcd"), Array.from("abzz"), 0.5), 0.5);
  },

  "splitLines は CRLF と末尾改行を Python と同じに扱う": () => {
    assert.deepEqual(splitLines("a\r\nb\n\nc\n"), ["a", "b", "", "c"]);
    assert.deepEqual(splitLines("a\r\nb", true), ["a\r\n", "b"]);
    assert.deepEqual(splitLines(""), []);
  },

  "フェンスと複数行コメント内の --- は区切りにしない": () => {
    const slides = parseSlides(deck("# A<br>B\n\n```\n---\n~~~\n# x\n```", "<!--\n---\n-->\n## <span>C</span>", "本文だけ"));
    assert.deepEqual(
      slides.map((s) => [s.page, s.heading]),
      [[0, ""], [1, "A B"], [2, "C"], [3, "本文だけ"]],
    );
  },

  "front-matter の外の variant-of はマーカーではない": () => {
    assert.equal(splitMarker(`# x\nvariant-of: a.md@${"0".repeat(40)}\n`).marker, null);
  },

  "バリアントのないデッキ": async () => {
    const root = repo({ "a.md": deck("# A") });
    assert.deepEqual(await list(root), []);
    assert.equal((await diffVariant(root, "a.md", "overrides")).ok, false);
    assert.equal((await diffVariant(root, "../a.md", "overrides")).ok, false);
  },

  "変更・追加・削除と、実ファイルの行番号（LF / CRLF）": async () => {
    for (const eol of ["\n", "\r\n"]) {
      const crlf = (s: string) => s.replaceAll("\n", eol);
      const base = crlf(deck("# 表紙", "## 消す\n\n全然ちがう内容", "## 推し\n\n- あいうえお", "## 末尾"));
      const variant = crlf(deck("# 表紙", "## 推し\n\n- あいうえおか", "## 末尾", "## 新規\n\n12345"));
      const root = repo({
        "deck.md": base,
        "deck.v.md": mark(variant, "deck.md", blobSha(base)),
        ".variants/deck.v.md.base": base,
      });
      const [summary] = await list(root);
      assert.equal(summary.state, "synced");
      assert.deepEqual(summary.counts, { changed: 1, added: 1, removed: 1 });
      const result = await diff(root, "deck.v.md");
      assert.deepEqual(entryLabels(result.entries), ["削除: 「消す」", "変更: p.2「推し」", "追加: p.4「新規」"]);
      assert.deepEqual(result.entries.map((e) => e.kind), ["equal-run", "removed", "changed", "equal-run", "added"]);
      const changed = result.entries[2];
      const lines = splitLines(mark(variant, "deck.md", blobSha(base)));
      assert.equal(lines[changed.new!.line - 1], "## 推し");
      assert.equal(splitLines(base)[changed.old!.line - 1], "## 推し");
      assert.deepEqual(changed.hunks.map((l) => l.type), ["ctx", "ctx", "del", "add"]);
      assert.equal(changed.hunks[3].segments?.filter((s) => s.hl).map((s) => s.text).join(""), "か");
    }
  },

  "書き直したスライドは見出しで、指定だけが同じスライドとは取り違えずに対応づける": async () => {
    const impact = (text: string) => `<!-- _class: impact -->\n<!-- _paginate: false -->\n\n${text}`;
    const base = deck("## 母音\n\nあいうえおかきくけこ", "## 母音\n\nさしすせそたちつてと", impact("# 質問"), "## 質問\n\nabcdefg", impact("# 終わり\n\n甲は以上"));
    const variant = deck("## 母音\n\nあいうえおかきくけこA", "## 母音\n\n0123456789", impact("# 終わり\n\n乙は以上"));
    const root = repo({
      "deck.md": base,
      "deck.v.md": mark(variant, "deck.md", blobSha(base)),
      ".variants/deck.v.md.base": base,
    });
    const result = await diff(root, "deck.v.md");
    assert.deepEqual(entryLabels(result.entries), ["変更: p.1「母音」", "変更: p.2「母音」", "削除: 「質問」 ×2", "変更: p.3「終わり」"]);
  },

  "本家が進むと behind になり、未取り込み表示に競合の印が付く": async () => {
    const old = deck("## 一\n\nあいうえお", "## 二\n\nかきくけこ", "## 三\n\nさしすせそ");
    const next = deck("## 一\n\nあいうえおA", "## 二\n\nかきくけこB", "## 三\n\nさしすせそ");
    const variant = deck("## 一\n\nあいうえおV", "## 二\n\nかきくけこ", "## 三\n\nさしすせそ");
    const root = repo({
      "deck.md": next,
      "deck.v.md": mark(variant, "deck.md", blobSha(old)),
      ".variants/deck.v.md.base": old,
    });
    assert.equal((await list(root))[0].state, "behind");
    const pending = await diff(root, "deck.v.md", "pending");
    assert.deepEqual(entryLabels(pending.entries), ["変更: p.1「一」", "変更: p.2「二」"]);
    assert.deepEqual(pending.entries.map((e) => e.conflict), [undefined, "possible", undefined, undefined]);
  },

  "壊れたスナップショットは git の blob で補い、無ければ snapshot-missing": async () => {
    const base = deck("## A\n\n本文");
    const sha = blobSha(base);
    const root = repo({
      "deck.md": base,
      "deck.v.md": mark(base, "deck.md", sha),
      ".variants/deck.v.md.base": "壊れた内容\n",
    });
    assert.equal((await list(root))[0].state, "snapshot-missing");
    assert.equal((await diffVariant(root, "deck.v.md", "overrides")).ok, false);
    const written = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: root, input: base }).toString().trim();
    assert.equal(written, sha);
    assert.equal((await list(root))[0].state, "synced");
  },

  "本家が無い・ワークスペース外を指す場合は base-missing": async () => {
    const outside = repo({ "secret.md": deck("## 秘密") });
    const base = deck("## A");
    const root = repo({
      "gone.v.md": mark(base, "gone.md", blobSha(base)),
      "esc.v.md": mark(base, "link.md", blobSha(base)),
      ".variants/gone.v.md.base": base,
    });
    symlinkSync(join(outside, "secret.md"), join(root, "link.md"));
    assert.deepEqual((await list(root)).map((v) => v.state), ["base-missing", "base-missing"]);
    assert.equal((await diffVariant(root, "gone.v.md", "pending")).ok, false);
    assert.equal((await diff(root, "gone.v.md")).entries.length, 1);
  },

  "左右比較の各側は、そのファイルと行番号まで一致する": async () => {
    for (const eol of ["\n", "\r\n"]) {
      const crlf = (t: string) => t.replaceAll("\n", eol);
      const base = crlf(deck("# 表紙", "## 消す\n\n全然ちがう内容", "## 推し\n\n- あいうえお", "## 末尾"));
      const variant = crlf(deck("# 表紙", "## 推し\n\n- あいうえおか", "## 末尾", "## 新規\n\n12345"));
      const marked = mark(variant, "deck.md", blobSha(base));
      const root = repo({ "deck.md": base, "deck.v.md": marked, ".variants/deck.v.md.base": base });
      const rows = await split(root, "deck.v.md");
      assertFile(rows, "left", base);
      assertFile(rows, "right", marked);
      // 追加・削除したスライドは片側だけで、区切りの --- はずれない
      for (const row of rows) {
        if (row.kind !== "line" || row.change !== "equal") continue;
        assert.equal(row.left!.text, undefined);
      }
      const marker = rows.find((r) => r.kind === "line" && r.change === "marker");
      assert.ok(marker?.kind === "line" && !marker.left && marker.right?.n === 3);
      const heads = rows.filter((r) => r.kind === "slide").map((r) => r.change);
      assert.deepEqual(heads, ["equal", "equal", "removed", "changed", "equal", "added"]);
      const removed = rows.slice(rows.findIndex((r) => r.kind === "slide" && r.change === "removed") + 1);
      for (const row of removed) {
        if (row.kind === "slide") break;
        assert.ok(row.left && !row.right);
      }
    }
  },

  "本家もバリアントなら左右の variant-of 行を同じ行に置き、未取り込みは現在の本家を右にする": async () => {
    const text = deck("## A");
    const middle = mark(text, "deck.md", blobSha(text));
    const top = mark(text, "deck.a.md", blobSha(text));
    const root = repo({
      "deck.md": text,
      "deck.a.md": middle,
      "deck.b.md": top,
      ".variants/deck.a.md.base": text,
      ".variants/deck.b.md.base": text,
    });
    const rows = await split(root, "deck.b.md");
    assertFile(rows, "left", middle);
    assertFile(rows, "right", top);
    const markers = rows.filter((r) => r.kind === "line" && r.change === "marker");
    assert.equal(markers.length, 1);
    assert.equal(changeStarts(buildItems(rows, { expanded: new Set(), showAll: false, unified: false })).length, 0);

    const next = deck("## A2");
    put(root, "deck.md", next);
    const pending = await split(root, "deck.a.md", "pending");
    assertFile(pending, "left", text);
    assertFile(pending, "right", next);
  },

  "変更の前後 3 行を残して折りたたみ、上下表示では削除を先に出す": async () => {
    const body = (mid: string[]) => [...Array.from({ length: 10 }, (_, i) => `- 前${i}`), ...mid, ...Array.from({ length: 10 }, (_, i) => `- 後${i}`)].join("\n");
    const base = deck(body(["- ひとつめ", "- ふたつめ"]));
    const root = repo({
      "deck.md": base,
      "deck.v.md": mark(deck(body(["- ひとつめ!", "- ふたつめ!"])), "deck.md", blobSha(base)),
      ".variants/deck.v.md.base": base,
    });
    const rows = await split(root, "deck.v.md");
    const lines = rows.filter((r) => r.kind === "line").length;
    const folded = buildItems(rows, { expanded: new Set(), showAll: false, unified: false });
    const gaps = folded.filter((i) => i.type === "gap");
    assert.equal(gaps.length, 2);
    assert.equal(folded.filter((i) => i.type === "split").length + gaps.reduce((n, g) => n + g.count, 0), lines);
    assert.equal(folded.filter((i) => i.type === "split").length, 8);
    // 隠れた見出しは折りたたみの直後に残る
    assert.equal(folded[folded.findIndex((i) => i.type === "gap") + 1].type, "slide");
    assert.equal(changeStarts(folded).length, 1);
    const opened = buildItems(rows, { expanded: new Set([gaps[0].id]), showAll: false, unified: false });
    assert.equal(opened.filter((i) => i.type === "gap").length, 1);
    assert.equal(buildItems(rows, { expanded: new Set(), showAll: true, unified: false }).filter((i) => i.type === "gap").length, 0);
    const unified = buildItems(rows, { expanded: new Set(), showAll: true, unified: true });
    const signs = unified.flatMap((i) => (i.type === "unified" && (i.line.sign === "add" || i.line.sign === "del") ? [i.line.sign] : []));
    assert.deepEqual(signs, ["del", "del", "add", "add"]);
    assert.equal(changeStarts(unified).length, 1);
  },

  "別々のフォルダの同じファイル名は、それぞれのフォルダを基準にする": async () => {
    const one = deck("## 一のデッキ");
    const two = deck("## 二のデッキ");
    const root = repo({
      "one/deck.md": one,
      "two/deep/deck.md": two,
      ...variantFiles("one/deck.v.md", "deck.md", one),
      ...variantFiles("two/deep/deck.v.md", "deck.md", two),
    });
    assert.deepEqual(
      (await nodes(root)).map((n) => [n.path, n.kind, n.base, n.state]),
      [
        ["one/deck.v.md", "variant", "one/deck.md", "synced"],
        ["two/deep/deck.v.md", "variant", "two/deep/deck.md", "synced"],
        ["one/deck.md", "origin", null, null],
        ["two/deep/deck.md", "origin", null, null],
      ],
    );
    assert.equal((await diff(root, "two/deep/deck.v.md")).base, "two/deep/deck.md");
  },

  "バリアントのバリアントは系譜になる": async () => {
    const base = deck("## A");
    const root = repo({
      "deck.md": base,
      ...variantFiles("deck.a.md", "deck.md", base),
      ...variantFiles("sub/deck.b.md", "../deck.a.md", base),
    });
    const all = await nodes(root);
    assert.deepEqual(
      buildTree(all).map((r) => [r.node.path, r.depth]),
      [["deck.md", 0], ["deck.a.md", 1], ["sub/deck.b.md", 2]],
    );
    const { chain, cycle } = lineage(all, "sub/deck.b.md");
    assert.deepEqual(chain.map((n) => n.path), ["deck.md", "deck.a.md", "sub/deck.b.md"]);
    assert.equal(cycle, false);
    assert.deepEqual(descendants(all, "deck.md").map((r) => r.node.path), ["deck.a.md", "sub/deck.b.md"]);
    assert.deepEqual(filterRows(buildTree(all), "deck.b").map((r) => r.node.path), ["deck.md", "deck.a.md", "sub/deck.b.md"]);
    assert.deepEqual(filterRows(buildTree(all), "deck.a").map((r) => r.node.path), ["deck.md", "deck.a.md"]);
  },

  "循環しても止まり、印が付く": async () => {
    const text = deck("## A");
    const root = repo({
      ...variantFiles("a.md", "b.md", text),
      ...variantFiles("b.md", "a.md", text),
      ...variantFiles("c.md", "a.md", text),
      ...variantFiles("self.md", "self.md", text),
    });
    const all = await nodes(root);
    assert.deepEqual(all.map((n) => [n.path, n.cycle]), [["a.md", true], ["b.md", true], ["c.md", true], ["self.md", true]]);
    assert.equal(buildTree(all).length, 4);
    assert.equal(lineage(all, "c.md").cycle, true);
    assert.equal(descendants(all, "a.md").length, 2);
  },

  "無い本家は見つからないノードになる": async () => {
    const root = repo(variantFiles("x/deck.v.md", "gone.md", deck("## A")));
    assert.deepEqual(
      (await nodes(root)).map((n) => [n.path, n.kind, n.exists, n.state]),
      [
        ["x/deck.v.md", "variant", true, "base-missing"],
        ["x/gone.md", "origin", false, null],
      ],
    );
  },

  "絶対パスや ./ はワークスペース相対にそろえ、外は拒否する": async () => {
    const root = repo({ "sub/a.md": "a" });
    assert.equal(await locate(root, join(root, "sub/a.md")), "sub/a.md");
    assert.equal(await locate(root, "./sub/a.md"), "sub/a.md");
    assert.equal(await locate(root, "/etc/hosts"), null);
    assert.equal(await locate(root, "../x.md"), null);
  },

  "node_modules・ドットフォルダ・深すぎる階層・リンク先は探さない": async () => {
    const text = deck("## A");
    const outside = repo(variantFiles("o.md", "deck.md", text));
    const root = repo({
      ...variantFiles("node_modules/n.md", "deck.md", text),
      ...variantFiles(".hidden/h.md", "deck.md", text),
      ...variantFiles("1/2/3/4/5/6/ok.md", "deck.md", text),
      ...variantFiles("1/2/3/4/5/6/7/deep.md", "deck.md", text),
    });
    symlinkSync(outside, join(root, "linked"));
    assert.deepEqual((await list(root)).map((n) => n.path), ["1/2/3/4/5/6/ok.md"]);
  },

  "同期コマンドは scripts/variant.py があるフォルダだけ": async () => {
    const root = repo({ "scripts/variant.py": "", "pkg/talk/scripts/variant.py": "", "other/a.md": "" });
    assert.equal(await syncCommandFor(root, "deck.v.md"), "python3 scripts/variant.py sync deck.v.md");
    assert.equal(await syncCommandFor(root, "pkg/talk/資料 $x.md"), "cd pkg/talk && python3 scripts/variant.py sync '資料 $x.md'");
    assert.equal(await syncCommandFor(root, "other/a.md"), null);
  },

  "監視は本家・スナップショットの変化と、増えたバリアントを拾う": async () => {
    const base = deck("## A");
    const root = repo({ "a/deck.md": base, ...variantFiles("a/deck.v.md", "deck.md", base) });
    const targets = await watchTargets(root);
    for (const path of ["a/deck.md", "a/deck.v.md", "a/.variants/deck.v.md.base"]) assert.ok(targets.includes(path), path);
    const first = await signature(root, targets);
    writeFileSync(join(root, "a/deck.md"), base + "x");
    assert.notEqual(first, await signature(root, targets));

    let count = 0;
    let other = 0;
    const stop = watchWorkspace(root, () => count++, 20, 50);
    const stopOther = watchWorkspace(root, () => other++, 20, 50);
    try {
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(count, 0);
      for (const [path, text] of Object.entries(variantFiles("b/new.v.md", "new.md", base))) put(root, path, text);
      await until(() => count > 0 && other > 0);
    } finally {
      stop();
      stopOther();
    }
  },

  "70 スライドを書き換えても 1 秒かからない": async () => {
    const slide = (i: number, tag: string) =>
      `## 見出し${i}\n\n${Array.from({ length: 6 }, (_, k) => `- ${tag}${i}-${k} の本文テキストです`).join("\n")}`;
    const base = deck(...Array.from({ length: 70 }, (_, i) => slide(i, "元")));
    const variant = deck(...Array.from({ length: 70 }, (_, i) => slide(i, "変")));
    const root = repo({
      "deck.md": base,
      "deck.v.md": mark(variant, "deck.md", blobSha(base)),
      ".variants/deck.v.md.base": base,
    });
    const started = performance.now();
    const result = await diff(root, "deck.v.md");
    const ms = performance.now() - started;
    assert.equal(result.counts.changed, 70);
    assert.ok(ms < 1000, `${ms} ms`);
    const again = performance.now();
    const rows = await split(root, "deck.v.md");
    assertFile(rows, "left", base);
    assert.ok(rows.length > 600);
    assert.ok(performance.now() - again < 1000);
  },
};

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  try {
    await run();
    console.log(`ok - ${name}`);
  } catch (error) {
    failed++;
    console.error(`not ok - ${name}`, error);
  }
}
for (const dir of temps) rmSync(dir, { recursive: true, force: true });
console.log(`${Object.keys(tests).length - failed}/${Object.keys(tests).length} passed`);
process.exit(failed ? 1 : 0);
