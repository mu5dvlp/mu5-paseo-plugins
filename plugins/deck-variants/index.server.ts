import { realpath } from "node:fs/promises";
import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import { locate } from "./server/files.ts";
import { diffVariant, listVariants, splitVariant } from "./server/repo.ts";
import { watchWorkspace } from "./server/watch.ts";
import { diffRpc, listRpc, locateRpc, splitRpc, watchSubscription } from "./shared/variants.ts";

type Paseo = PluginHandlerContext["paseo"];

const NO_FOLDER = "ワークスペースのフォルダが見つかりません";

/** クライアントのパスは信用せず、workspaceId からフォルダを引く。 */
async function workspaceRoot(paseo: Paseo, workspaceId: string): Promise<string | null> {
  try {
    const ref = paseo.workspaces.ref(workspaceId);
    if (!ref.directory) await ref.refresh();
    return ref.directory ? await realpath(ref.directory) : null;
  } catch {
    return null;
  }
}

async function guard<T>(paseo: Paseo, workspaceId: string, run: (root: string) => Promise<T>) {
  const root = await workspaceRoot(paseo, workspaceId);
  if (!root) return { ok: false as const, error: NO_FOLDER };
  try {
    return await run(root);
  } catch (error) {
    console.error(error);
    return { ok: false as const, error: "ファイルを読み取れませんでした" };
  }
}

export default function contribute(server: PluginServerContext) {
  server.handle(listRpc, ({ workspaceId }, { paseo }) => guard(paseo, workspaceId, listVariants));
  server.handle(diffRpc, ({ workspaceId, path, mode }, { paseo }) =>
    guard(paseo, workspaceId, (root) => diffVariant(root, path, mode)),
  );
  server.handle(splitRpc, ({ workspaceId, path, mode }, { paseo }) =>
    guard(paseo, workspaceId, (root) => splitVariant(root, path, mode)),
  );
  server.handle(locateRpc, ({ workspaceId, path }, { paseo }) =>
    guard(paseo, workspaceId, async (root) => {
      const found = await locate(root, path);
      return found ? { ok: true as const, path: found } : { ok: false as const, error: "ワークスペース外のファイルです" };
    }),
  );
  server.handle(watchSubscription, async ({ workspaceId }, { paseo, push, signal }) => {
    const root = await workspaceRoot(paseo, workspaceId);
    if (!root || signal.aborted) return () => {};
    return watchWorkspace(root, () => {
      push({ type: "changed" }).catch((error) => console.error(error));
    });
  });
  return () => {};
}
