import { stampOf, type Stamps } from "./stamps.ts";

const INTERVAL = 700;
const NO_RENDER_AFTER = 5000;

/**
 * 最後の描画で読んだファイルの mtime と大きさを見比べる。
 * 描画時点の値を基準にするので、描画と監視開始の間の変更も落とさない。
 */
export function watchStamps(current: () => Stamps | undefined, changed: () => void): () => void {
  let pushed = "";
  let busy = false;
  const started = Date.now();
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const base = current();
      if (!base) {
        // プラグインの再読み込み後などで描画の記録がないときは、一度だけ再描画を促す
        if (!pushed && Date.now() - started > NO_RENDER_AFTER) {
          pushed = "no-render";
          changed();
        }
        return;
      }
      const now = await Promise.all([...base].map(async ([path, stamp]) => [path, stamp, await stampOf(path)] as const));
      const diff = now.filter(([, before, after]) => before !== after);
      const signature = JSON.stringify(diff);
      if (diff.length && signature !== pushed) {
        pushed = signature;
        changed();
      }
    } finally {
      busy = false;
    }
  }, INTERVAL);
  return () => clearInterval(timer);
}
