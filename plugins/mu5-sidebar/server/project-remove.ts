import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { PROJECT_ID_PATTERN, type projectRemoveRpc } from "../shared/project-remove";

const run = promisify(execFile);
const TIMEOUT_MS = 30_000;

/**
 * Not a public SDK API: the plugin SDK cannot remove projects, so this runs the paseo CLI
 * (`PASEO_CLI`, set by the app for plugin servers; falls back to `paseo` on PATH).
 */
async function paseo(args: string[]): Promise<string> {
  const cli = process.env.PASEO_CLI || "paseo";
  const home = process.env.PASEO_HOME ? ["--home", process.env.PASEO_HOME] : [];
  const { stdout } = await run(cli, [...args, ...home], { timeout: TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 });
  return stdout;
}

function failure(error: unknown): string {
  const stderr = (error as { stderr?: unknown }).stderr;
  const text = typeof stderr === "string" ? stderr.trim() : "";
  return text || (error instanceof Error ? error.message : String(error));
}

export async function removeProject({
  projectId,
}: RpcInput<typeof projectRemoveRpc>): Promise<RpcOutput<typeof projectRemoveRpc>> {
  if (!PROJECT_ID_PATTERN.test(projectId)) return { removed: false, error: "プロジェクト ID が正しくありません。" };
  try {
    // The RPC is routed to one host; only delete what this daemon actually has.
    const listed: unknown = JSON.parse(await paseo(["project", "ls", "--json"]));
    const known = Array.isArray(listed) && listed.some((item) => (item as { projectId?: unknown })?.projectId === projectId);
    if (!known) return { removed: false, error: "このホストにそのプロジェクトはありません（別のホストのプロジェクトは削除できません）。" };
    await paseo(["project", "delete", projectId, "--json"]);
    return { removed: true, error: null };
  } catch (error) {
    console.error(`project remove failed: ${failure(error)}`);
    return { removed: false, error: failure(error) };
  }
}
