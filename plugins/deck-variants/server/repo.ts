// ワークスペース内のバリアントを読む。書き込みもリポジトリのコード実行もしない。
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { posix } from "node:path";
import type { DiffMode, DiffResult, ListResult, SplitResult, VariantNode, VariantState } from "../shared/variants.ts";
import { buildEntries, countEntries } from "./diff.ts";
import { discover, type Found } from "./discover.ts";
import { decoder, isFileInside, isOutside, locate, MAX_BYTES, readInside, realInside } from "./files.ts";
import { splitMarker, splitLines, type Marker } from "./slides.ts";
import { buildSplit, type SplitSide } from "./split.ts";

export const SYNC_SCRIPT = "scripts/variant.py";

export function blobSha(text: string): string {
  const data = Buffer.from(text, "utf8");
  return createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");
}

/** 本家はバリアントのフォルダからの相対。ワークスペース外を指すものはそのまま返す。 */
export function basePathOf(path: string, base: string): string {
  return posix.isAbsolute(base) ? base : posix.join(posix.dirname(path), base);
}

export function snapshotPathOf(path: string): string {
  return posix.join(posix.dirname(path), ".variants", `${posix.basename(path)}.base`);
}

async function catBlob(root: string, dir: string, sha: string): Promise<string | null> {
  const cwd = dir === "." ? root : await realInside(root, dir);
  if (!cwd || !/^[0-9a-f]{40}$/.test(sha)) return null;
  return new Promise((resolve) => {
    execFile(
      "git",
      ["cat-file", "blob", sha],
      { cwd, encoding: "buffer", maxBuffer: MAX_BYTES, timeout: 10_000 },
      (error, stdout) => {
        if (error) return resolve(null);
        try {
          resolve(decoder.decode(stdout));
        } catch {
          resolve(null);
        }
      },
    );
  });
}

async function findSnapshot(root: string, path: string, sha: string): Promise<string | null> {
  const saved = await readInside(root, snapshotPathOf(path));
  if (saved !== null && blobSha(saved) === sha) return saved;
  const blob = await catBlob(root, posix.dirname(path), sha);
  return blob !== null && blobSha(blob) === sha ? blob : null;
}

type Deck = { content: string; marker: Marker | null; markerText?: string };
type Variant = Deck & { path: string; marker: Marker };

async function loadDeck(root: string, path: string): Promise<Deck | null> {
  const text = await readInside(root, path);
  if (text === null) return null;
  const { content, marker } = splitMarker(text);
  return { content, marker, markerText: marker ? splitLines(text)[marker.line] : undefined };
}

async function loadVariant(root: string, path: string): Promise<Variant | null> {
  const deck = await loadDeck(root, path);
  return deck?.marker ? { ...deck, marker: deck.marker, path } : null;
}

async function loadContext(root: string, variant: Variant) {
  const basePath = basePathOf(variant.path, variant.marker.base);
  const base = isOutside(basePath) ? null : await loadDeck(root, basePath);
  const snapshot = await findSnapshot(root, variant.path, variant.marker.sha);
  const state: VariantState = !base
    ? "base-missing"
    : snapshot === null
      ? "snapshot-missing"
      : blobSha(base.content) !== variant.marker.sha
        ? "behind"
        : "synced";
  return { basePath, base, snapshot, state };
}

// コピーして実行されるので、ファイル名は必要に応じて引用する
function quote(text: string): string {
  return /^[\p{L}\p{N}_./][\p{L}\p{N}_./-]*$/u.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;
}

/** 同期ツールがあるかを調べるだけで、実行はしない。 */
export async function syncCommandFor(root: string, path: string): Promise<string | null> {
  const dir = posix.dirname(path);
  if (!(await isFileInside(root, posix.join(dir, SYNC_SCRIPT)))) return null;
  const name = posix.basename(path);
  const command = `python3 ${SYNC_SCRIPT} sync ${name.startsWith("-") ? "-- " : ""}${quote(name)}`;
  return dir === "." ? command : `cd ${quote(dir.startsWith("-") ? `./${dir}` : dir)} && ${command}`;
}

/** 見つけたバリアントに、本家を辿って見つかる分（探索の対象外にある親）を足す。 */
export async function variantGraph(root: string) {
  const { variants, truncated } = await discover(root);
  const markers = new Map(variants.map((v: Found) => [v.path, v.marker]));
  const queue = [...markers];
  for (let i = 0; i < queue.length; i++) {
    const basePath = basePathOf(queue[i][0], queue[i][1].base);
    if (markers.has(basePath) || isOutside(basePath)) continue;
    const parent = await loadVariant(root, basePath);
    if (parent) {
      markers.set(basePath, parent.marker);
      queue.push([basePath, parent.marker]);
    }
  }
  return { markers, truncated };
}

function inCycle(markers: Map<string, Marker>, path: string): boolean {
  const seen = new Set<string>();
  let current = path;
  let marker = markers.get(current);
  while (marker) {
    if (seen.has(current)) return true;
    seen.add(current);
    current = basePathOf(current, marker.base);
    marker = markers.get(current);
  }
  return false;
}

export async function listVariants(root: string): Promise<ListResult> {
  const { markers, truncated } = await variantGraph(root);
  const nodes: VariantNode[] = [];
  const origins = new Set<string>();
  for (const path of [...markers.keys()].sort()) {
    const variant = await loadVariant(root, path);
    if (!variant) continue;
    const { basePath, snapshot, state } = await loadContext(root, variant);
    if (!markers.has(basePath)) origins.add(basePath);
    const counts =
      snapshot === null
        ? null
        : countEntries(
            buildEntries({ content: snapshot, markerLine: null }, { content: variant.content, markerLine: null }),
          );
    nodes.push({
      path,
      kind: "variant",
      base: basePath,
      exists: true,
      state,
      counts,
      cycle: inCycle(markers, path),
      syncCommand: await syncCommandFor(root, path),
    });
  }
  for (const path of [...origins].sort()) {
    const exists = !isOutside(path) && (await isFileInside(root, path));
    nodes.push({ path, kind: "origin", base: null, exists, state: null, counts: null, cycle: false, syncCommand: null });
  }
  return { ok: true, nodes, truncated };
}

/** 比較する 2 つの版をそろえる。行単位の左右比較とスライド別の表示で共通。 */
async function loadComparison(root: string, input: string, mode: DiffMode) {
  const path = await locate(root, input);
  if (!path || !path.endsWith(".md")) return { ok: false as const, error: `${input} はワークスペース内の Markdown ではありません` };
  const variant = await loadVariant(root, path);
  if (!variant) {
    return { ok: false as const, error: `${path} はバリアントではありません（variant-of 行がないか、読み取れません）` };
  }
  const { basePath, base, snapshot, state } = await loadContext(root, variant);
  if (snapshot === null) {
    return {
      ok: false as const,
      error: `取り込み済みの本家の版（${variant.marker.sha.slice(0, 10)}）が見つかりません。${snapshotPathOf(path)} を git から復元してください。`,
    };
  }
  const meta = { path, base: basePath, state, mode };
  const side = (deck: Deck): SplitSide => ({
    content: deck.content,
    markerLine: deck.marker?.line ?? null,
    markerText: deck.markerText,
  });
  if (mode === "pending") {
    if (!base) return { ok: false as const, error: `本家 ${basePath} が見つかりません` };
    const from: SplitSide = { content: snapshot, markerLine: null };
    return { ok: true as const, meta, from, to: side(base), override: variant.content };
  }
  // 本家が同期済みなら旧側は実ファイルそのもの。本家もバリアントならマーカー行がある。
  const from: SplitSide =
    state === "synced" && base ? { ...side(base), content: snapshot } : { content: snapshot, markerLine: null };
  return { ok: true as const, meta, from, to: side(variant), override: undefined };
}

export async function diffVariant(root: string, input: string, mode: DiffMode): Promise<DiffResult> {
  const loaded = await loadComparison(root, input, mode);
  if (!loaded.ok) return loaded;
  const entries = buildEntries(loaded.from, loaded.to, loaded.override);
  return { ok: true, ...loaded.meta, entries, counts: countEntries(entries) };
}

export async function splitVariant(root: string, input: string, mode: DiffMode): Promise<SplitResult> {
  const loaded = await loadComparison(root, input, mode);
  if (!loaded.ok) return loaded;
  return { ok: true, ...loaded.meta, rows: buildSplit(loaded.from, loaded.to) };
}
