import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { pullRequestRpc, pullRequestsRpc } from "../shared/pull-requests";

const run = promisify(execFile);
const TIMEOUT_MS = 20_000;
const MAX_BUFFER = 8 * 1024 * 1024;
const FIELDS = "number,title,url,state,isDraft,headRefName,isCrossRepository,updatedAt";

/** Common install locations, tried when the daemon's PATH is minimal. */
const FALLBACK_PATHS = [
  "/opt/homebrew/bin/gh",
  "/usr/local/bin/gh",
  "/usr/bin/gh",
  "/home/linuxbrew/.linuxbrew/bin/gh",
  "C:\\Program Files\\GitHub CLI\\gh.exe",
];

type Output = RpcOutput<typeof pullRequestsRpc>;
type PullRequest = Output["pullRequests"][number];

let detectedPath: string | undefined;

function isEnoent(error: unknown): boolean {
  return (error as { code?: unknown } | undefined)?.code === "ENOENT";
}

async function gh(args: string[], cwd: string) {
  const options = {
    cwd,
    timeout: TIMEOUT_MS,
    maxBuffer: MAX_BUFFER,
    env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" },
  };
  try {
    return await run(detectedPath ?? "gh", args, options);
  } catch (error) {
    if (!isEnoent(error) || detectedPath) throw error;
    const fallback = FALLBACK_PATHS.find((candidate) => existsSync(candidate));
    if (!fallback) throw error;
    detectedPath = fallback;
    return await run(fallback, args, options);
  }
}

/** A short, token-free message for the log and the client. */
function shortMessage(error: unknown): string {
  if (isEnoent(error)) return "gh コマンドが見つかりません。";
  if ((error as { killed?: unknown }).killed) return "gh がタイムアウトしました。";
  const stderr = (error as { stderr?: unknown }).stderr;
  const text = typeof stderr === "string" && stderr.trim() ? stderr : error instanceof Error ? error.message : String(error);
  const line = text.trim().split(/\r?\n/).find((l) => l.trim()) ?? "gh の実行に失敗しました。";
  return line
    .replace(/\b(gh[pousr]_|github_pat_)[A-Za-z0-9_]+/g, "[redacted]")
    .slice(0, 200);
}

function toState(state: unknown, isDraft: unknown): PullRequest["state"] | null {
  if (state === "OPEN") return isDraft === true ? "draft" : "open";
  if (state === "MERGED") return "merged";
  if (state === "CLOSED") return "closed";
  return null;
}

/** Maps one `gh` JSON object to an item; null when a field is missing or the state is unknown. */
function toItem(item: Record<string, unknown> | null | undefined): PullRequest | null {
  if (!item) return null;
  const state = toState(item.state, item.isDraft);
  if (
    !state ||
    typeof item.number !== "number" ||
    typeof item.title !== "string" ||
    typeof item.url !== "string" ||
    typeof item.headRefName !== "string" ||
    typeof item.updatedAt !== "string"
  )
    return null;
  return {
    number: item.number,
    title: item.title,
    url: item.url,
    state,
    headRefName: item.headRefName,
    updatedAt: item.updatedAt,
  };
}

function parse(stdout: string): PullRequest[] {
  const raw: unknown = JSON.parse(stdout);
  if (!Array.isArray(raw)) throw new Error("gh の出力が配列ではありません。");
  const result: PullRequest[] = [];
  for (const item of raw as Record<string, unknown>[]) {
    if (!item || item.isCrossRepository === true) continue;
    const mapped = toItem(item);
    if (mapped) result.push(mapped);
  }
  return result;
}

/**
 * Runs `gh pr list` in the project root. The root comes from the daemon, never from the client.
 * Any failure returns an empty list with a short message instead of throwing.
 */
export async function listPullRequests(
  { projectId }: RpcInput<typeof pullRequestsRpc>,
  { paseo }: PluginHandlerContext,
): Promise<Output> {
  try {
    const { projects } = await paseo.projects.list();
    const project = projects.find((p) => p.projectId === projectId);
    if (!project || !isAbsolute(project.projectRootPath)) return { pullRequests: [], error: null };
    const { stdout } = await gh(["pr", "list", "--state", "all", "--limit", "100", "--json", FIELDS], project.projectRootPath);
    return { pullRequests: parse(stdout), error: null };
  } catch (error) {
    const message = shortMessage(error);
    console.error(`pull request list failed: ${message}`);
    return { pullRequests: [], error: message };
  }
}

/**
 * Runs `gh pr view <number>` in the project root, for pull requests the user linked by hand.
 * Cross-repository PRs are fine here. Failures return `pullRequest: null` with a short message.
 */
export async function getPullRequest(
  { projectId, number }: RpcInput<typeof pullRequestRpc>,
  { paseo }: PluginHandlerContext,
): Promise<RpcOutput<typeof pullRequestRpc>> {
  try {
    const { projects } = await paseo.projects.list();
    const project = projects.find((p) => p.projectId === projectId);
    if (!project || !isAbsolute(project.projectRootPath)) return { pullRequest: null, error: null };
    const { stdout } = await gh(["pr", "view", String(number), "--json", FIELDS], project.projectRootPath);
    const raw: unknown = JSON.parse(stdout);
    const item = toItem(raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null);
    return item ? { pullRequest: item, error: null } : { pullRequest: null, error: "PR の情報を読み取れませんでした。" };
  } catch (error) {
    const message = shortMessage(error);
    console.error(`pull request view failed: ${message}`);
    return { pullRequest: null, error: message };
  }
}
