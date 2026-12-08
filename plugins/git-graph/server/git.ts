import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { execCommand } from "@getpaseo/plugin/server";
import type { Commit, gitLogRpc } from "../shared/git";

const FIELD = "\x1f";
const RECORD = "\x1e";
const FORMAT = ["%H", "%P", "%D", "%an", "%ae", "%at", "%s"].join("%x1f") + "%x1e";

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execCommand("git", ["-c", "color.ui=never", ...args], {
    cwd,
    maxBuffer: 64 * 1024 * 1024,
    timeout: 20_000,
  });
  return stdout;
}

async function tryGit(cwd: string, args: string[]): Promise<string | null> {
  try {
    return (await git(cwd, args)).trim() || null;
  } catch {
    return null;
  }
}

function parseRefs(raw: string): string[] {
  if (!raw.trim()) return [];
  return raw
    .split(",")
    .map((ref) => ref.trim())
    .filter((ref) => ref.length > 0 && ref !== "refs/stash");
}

export function parseLog(stdout: string): Commit[] {
  const commits: Commit[] = [];
  for (const record of stdout.split(RECORD)) {
    const line = record.replace(/^\n+/, "");
    if (!line) continue;
    const [hash, parents, refs, author, email, at, subject] = line.split(FIELD);
    if (!hash) continue;
    commits.push({
      hash,
      parents: parents ? parents.split(" ").filter(Boolean) : [],
      refs: parseRefs(refs ?? ""),
      author: author ?? "",
      email: email ?? "",
      timestamp: Number(at) || 0,
      subject: subject ?? "",
    });
  }
  return commits;
}

export async function readLog({
  directory,
  limit,
  allBranches,
}: RpcInput<typeof gitLogRpc>): Promise<RpcOutput<typeof gitLogRpc>> {
  const inside = await tryGit(directory, ["rev-parse", "--is-inside-work-tree"]);
  if (inside !== "true") {
    return { ok: false, error: "このワークスペースは Git リポジトリではありません。" };
  }
  const head = await tryGit(directory, ["rev-parse", "HEAD"]);
  if (!head) {
    return { ok: true, head: null, branch: null, remotes: [], commits: [], hasMore: false };
  }
  const branch = await tryGit(directory, ["symbolic-ref", "--short", "-q", "HEAD"]);
  const remotes = ((await tryGit(directory, ["remote"])) ?? "").split("\n").filter(Boolean);
  const revs = allBranches ? ["--branches", "--remotes", "--tags", "HEAD"] : ["HEAD"];
  try {
    const stdout = await git(directory, [
      "log",
      "--date-order",
      "--decorate=short",
      `--format=${FORMAT}`,
      `--max-count=${limit + 1}`,
      ...revs,
      "--",
    ]);
    const commits = parseLog(stdout);
    const hasMore = commits.length > limit;
    return { ok: true, head, branch, remotes, commits: commits.slice(0, limit), hasMore };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[git-graph] git log failed:", message);
    return { ok: false, error: `git log に失敗しました: ${message}` };
  }
}
