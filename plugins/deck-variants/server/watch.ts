// バリアント・本家・スナップショットの変化を見る。タブが複数でも、監視はワークスペースごとに 1 つ。
import { stat } from "node:fs/promises";
import { join, posix } from "node:path";
import { isOutside } from "./files.ts";
import { basePathOf, snapshotPathOf, SYNC_SCRIPT, variantGraph } from "./repo.ts";

const POLL_MS = 700;
const RESCAN_MS = 5000;

export async function watchTargets(root: string): Promise<string[]> {
  const { markers } = await variantGraph(root);
  const targets = new Set<string>();
  for (const [path, marker] of markers) {
    const base = basePathOf(path, marker.base);
    targets.add(path);
    // まだ無いファイルも入れておくと、作られたときに気づける
    if (!isOutside(base)) targets.add(base);
    targets.add(snapshotPathOf(path));
    targets.add(posix.join(posix.dirname(path), SYNC_SCRIPT));
  }
  return [...targets].sort();
}

export async function signature(root: string, targets: string[]): Promise<string> {
  const parts = await Promise.all(
    targets.map(async (path) => {
      try {
        const info = await stat(join(root, path));
        return `${path}:${info.mtimeMs}:${info.size}`;
      } catch {
        return path;
      }
    }),
  );
  return parts.join("\n");
}

type Watcher = { listeners: Set<() => void>; stop(): void };
const watchers = new Map<string, Watcher>();

function start(root: string, pollMs: number, rescanMs: number): Watcher {
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let targets: string[] = [];
  let last: string | undefined;
  let nextScan = 0;
  const tick = async () => {
    try {
      if (Date.now() >= nextScan) {
        const started = Date.now();
        targets = await watchTargets(root);
        // 大きいリポジトリでは、走査にかかった時間に応じて間隔を空ける
        nextScan = Date.now() + Math.max(rescanMs, (Date.now() - started) * 20);
      }
      const next = await signature(root, targets);
      if (last !== undefined && next !== last) for (const listener of listeners) listener();
      last = next;
    } catch (error) {
      console.error(error);
    }
    if (!stopped) timer = setTimeout(tick, pollMs);
  };
  void tick();
  return {
    listeners,
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

export function watchWorkspace(root: string, listener: () => void, pollMs = POLL_MS, rescanMs = RESCAN_MS): () => void {
  const watcher = watchers.get(root) ?? start(root, pollMs, rescanMs);
  watchers.set(root, watcher);
  watcher.listeners.add(listener);
  return () => {
    watcher.listeners.delete(listener);
    if (!watcher.listeners.size && watchers.get(root) === watcher) {
      watcher.stop();
      watchers.delete(root);
    }
  };
}
