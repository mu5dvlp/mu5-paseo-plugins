import type { Asset } from "../shared/rpc";

const CONCURRENCY = 3;

type Read = (path: string, offset: number) => Promise<{ ok: true; base64: string; nextOffset: number | null } | { ok: false; error: string }>;

/** フレームから要求されたアセットを読み、届いた塊をそのまま流す。 */
export function createAssetLoader(read: Read, post: (message: object) => void) {
  let generation = 0;
  let active = 0;
  const queue: Asset[] = [];
  const pending = new Set<string>();

  async function transfer(asset: Asset, mine: number) {
    let offset = 0;
    for (let i = 0; ; i++) {
      const result = await read(asset.path, offset);
      if (mine !== generation) return;
      if (!result.ok) return post({ t: "assetError", key: asset.key, error: result.error });
      const done = result.nextOffset === null;
      post({ t: "asset", key: asset.key, i, data: result.base64, mime: asset.mime, done, total: asset.size });
      if (result.nextOffset === null) return;
      offset = result.nextOffset;
    }
  }

  function pump() {
    while (active < CONCURRENCY && queue.length) {
      const asset = queue.shift()!;
      const mine = generation;
      active++;
      transfer(asset, mine)
        .catch(() => {
          if (mine === generation) post({ t: "assetError", key: asset.key, error: "読み込めませんでした" });
        })
        .finally(() => {
          if (mine !== generation) return;
          active--;
          pending.delete(asset.key);
          pump();
        });
    }
  }

  return {
    request(asset: Asset) {
      if (pending.has(asset.key)) return;
      pending.add(asset.key);
      queue.push(asset);
      pump();
    },
    /** フレームが読み直されたら、送りかけのものは捨てる */
    reset() {
      generation++;
      active = 0;
      queue.length = 0;
      pending.clear();
    },
  };
}
