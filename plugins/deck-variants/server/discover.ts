// ワークスペース全体から、variant-of 行を持つ *.md を探す。
import type { Dirent } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { readHead } from "./files.ts";
import { splitMarker, type Marker } from "./slides.ts";

export const MAX_DEPTH = 6;
const MAX_DIRS = 5000;
const MAX_DECKS = 5000;

export type Found = { path: string; marker: Marker };

// 変わっていないファイルは読み直さない
const cache = new Map<string, { key: string; marker: Marker | null }>();

async function markerOf(root: string, path: string): Promise<Marker | null> {
  const absolute = join(root, path);
  const info = await stat(absolute).catch(() => null);
  if (!info?.isFile()) return null;
  const key = `${info.mtimeMs}:${info.size}`;
  const hit = cache.get(absolute);
  if (hit?.key === key) return hit.marker;
  const head = await readHead(root, path);
  const marker = head?.startsWith("---") ? splitMarker(head).marker : null;
  cache.set(absolute, { key, marker });
  return marker;
}

export async function discover(root: string): Promise<{ variants: Found[]; truncated: boolean }> {
  const variants: Found[] = [];
  // 浅いフォルダから順に見るので、上限に当たっても手前のものは残る
  const queue = [{ dir: "", depth: 0 }];
  let decks = 0;
  let truncated = false;
  for (let index = 0; index < queue.length; index++) {
    const { dir, depth } = queue[index];
    const entries = await readdir(join(root, dir), { withFileTypes: true }).catch((): Dirent[] => []);
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        // シンボリックリンクは isDirectory() が false なので辿らない
        if (depth >= MAX_DEPTH || entry.name === "node_modules" || entry.name.startsWith(".")) continue;
        if (queue.length >= MAX_DIRS) truncated = true;
        else queue.push({ dir: path, depth: depth + 1 });
      } else if (entry.name.endsWith(".md") && (entry.isFile() || entry.isSymbolicLink())) {
        if (decks >= MAX_DECKS) {
          truncated = true;
          continue;
        }
        decks++;
        const marker = await markerOf(root, path);
        if (marker) variants.push({ path, marker });
      }
    }
  }
  return { variants, truncated };
}
