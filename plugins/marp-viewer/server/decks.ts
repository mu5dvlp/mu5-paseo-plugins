import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { firstHeading, isMarpDeck } from "./markdown.ts";

const MAX_DEPTH = 5;
const MAX_DECKS = 300;
// 巨大なワークスペースで固まらないように、見るフォルダ数にも上限を置く
const MAX_DIRS = 5000;

export async function listDecks(root: string) {
  const decks: { path: string; title: string; mtime: number }[] = [];
  let truncated = false;
  let dirs = 0;
  // 浅い階層から見る
  let queue = [""];
  for (let depth = 0; depth <= MAX_DEPTH && queue.length; depth++) {
    const next: string[] = [];
    for (const dir of queue) {
      if (++dirs > MAX_DIRS || decks.length >= MAX_DECKS) {
        truncated = true;
        break;
      }
      const entries = await readdir(join(root, dir), { withFileTypes: true }).catch(() => []);
      for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
        const path = dir ? `${dir}/${entry.name}` : entry.name;
        if (entry.isDirectory()) next.push(path);
        else if (entry.isFile() && /\.md$/i.test(entry.name)) {
          const info = await stat(join(root, path)).catch(() => null);
          if (!info || info.size > 2 * 1024 * 1024) continue;
          const source = await readFile(join(root, path), "utf8").catch(() => "");
          if (!isMarpDeck(source)) continue;
          if (decks.length >= MAX_DECKS) truncated = true;
          else decks.push({ path, title: firstHeading(source), mtime: info.mtimeMs });
        }
      }
    }
    queue = next;
  }
  decks.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { decks, truncated };
}
