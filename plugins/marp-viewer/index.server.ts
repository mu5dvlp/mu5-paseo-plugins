import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import { readAssetChunk } from "./server/assets.ts";
import { listDecks } from "./server/decks.ts";
import { resolveInside } from "./server/paths.ts";
import { renderDeck } from "./server/render.ts";
import type { Stamps } from "./server/stamps.ts";
import { watchStamps } from "./server/watch.ts";
import { assetRead, decksList, deckRender, deckWatch } from "./shared/rpc.ts";

type Paseo = PluginHandlerContext["paseo"];

const MAX_CACHE = 50;
const NO_WORKSPACE = "ワークスペースのフォルダが分かりません";

/** フォルダはクライアントの申告ではなく、ワークスペース ID からサーバーで引く。 */
async function workspaceDir(paseo: Paseo, id: string): Promise<string | null> {
  const ref = paseo.workspaces.ref(id);
  if (!ref.directory) await ref.refresh();
  return ref.directory;
}

export default function contribute(server: PluginServerContext) {
  const rendered = new Map<string, Stamps>();
  // 監視は入力のパス (絶対パスのこともある) と同じキーで引く
  const keyOf = async (root: string, path: string) => {
    const found = await resolveInside(root, path);
    return `${root}\0${found.ok ? found.file.full : path}`;
  };

  server.handle(decksList, async ({ workspaceId }, { paseo }) => {
    const root = await workspaceDir(paseo, workspaceId);
    if (!root) return { ok: false as const, error: NO_WORKSPACE };
    try {
      return { ok: true as const, ...(await listDecks(root)) };
    } catch {
      return { ok: false as const, error: "ワークスペースを読み取れませんでした" };
    }
  });

  server.handle(deckRender, async ({ workspaceId, path }, { paseo }) => {
    const root = await workspaceDir(paseo, workspaceId);
    if (!root) return { ok: false as const, error: NO_WORKSPACE };
    try {
      const { stamps, ...result } = await renderDeck(root, path);
      if (stamps) {
        const key = await keyOf(root, path);
        rendered.delete(key);
        rendered.set(key, stamps);
        if (rendered.size > MAX_CACHE) rendered.delete(rendered.keys().next().value!);
      }
      return result;
    } catch (error) {
      return { ok: false as const, error: `読み込めませんでした: ${error instanceof Error ? error.message : String(error)}` };
    }
  });

  server.handle(assetRead, async ({ workspaceId, path, offset }, { paseo }) => {
    const root = await workspaceDir(paseo, workspaceId);
    if (!root) return { ok: false as const, error: NO_WORKSPACE };
    return readAssetChunk(root, path, offset);
  });

  server.handle(deckWatch, async ({ workspaceId, path }, { paseo, push, signal }) => {
    const root = await workspaceDir(paseo, workspaceId);
    if (!root || signal.aborted) return () => {};
    const key = await keyOf(root, path);
    return watchStamps(
      () => rendered.get(key),
      () => void push({ type: "changed" }),
    );
  });

  return () => rendered.clear();
}
