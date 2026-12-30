import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { PROJECT_ID_PATTERN } from "../shared/project-remove";
import type { projectRevealRpc } from "../shared/project-reveal";

const run = promisify(execFile);
const TIMEOUT_MS = 10_000;

type Output = RpcOutput<typeof projectRevealRpc>;

function failure(error: string): Output {
  return { revealed: false, error };
}

/** Runs `open -R <root>`. The root comes from the daemon, never from the client. */
export async function revealProject(
  { projectId }: RpcInput<typeof projectRevealRpc>,
  { paseo }: PluginHandlerContext,
): Promise<Output> {
  if (!PROJECT_ID_PATTERN.test(projectId)) return failure("プロジェクト ID が正しくありません。");
  try {
    const { projects } = await paseo.projects.list();
    const project = projects.find((p) => p.projectId === projectId);
    if (!project) return failure("このホストにそのプロジェクトはありません（別のホストのプロジェクトは表示できません）。");
    const root = project.projectRootPath;
    if (!isAbsolute(root)) return failure("プロジェクトのフォルダが絶対パスではありません。");
    if (!existsSync(root)) return failure(`フォルダが見つかりません（外付けドライブが外れていないか確認してください）: ${root}`);
    if (process.platform !== "darwin") return failure("Finder で表示できるのは、デーモンが macOS のときだけです。");
    await run("/usr/bin/open", ["-R", root], { timeout: TIMEOUT_MS });
    return { revealed: true, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`project reveal failed: ${message}`);
    return failure(`Finder で表示できませんでした: ${message}`);
  }
}
