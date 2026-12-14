import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { execCommand } from "@getpaseo/plugin/server";
import type { Branch, Commit, gitBranchesRpc, gitLogRpc } from "../shared/git";

const FIELD = "\x1f";
const RECORD = "\x1e";
const FORMAT = ["%H", "%P", "%D", "%an", "%ae", "%at", "%s"].join("%x1f") + "%x1e";

export async function git(
  cwd: string,
  args: string[],
  options: { timeout?: number; env?: Record<string, string | undefined> } = {},
): Promise<string> {
  const { stdout } = await execCommand("git", ["-c", "color.ui=never", ...args], {
    cwd,
    maxBuffer: 64 * 1024 * 1024,
    timeout: options.timeout ?? 20_000,
    ...(options.env ? { env: options.env } : {}),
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

const BRANCH_FORMAT = ["%(refname)", "%(refname:short)", "%(HEAD)", "%(symref)", "%(upstream)"].join("%1f");

/** Local and remote branches. Symbolic refs such as origin/HEAD are left out. */
export async function listBranches(cwd: string): Promise<Branch[]> {
  const stdout = await git(cwd, [
    "for-each-ref",
    "--sort=refname",
    `--format=${BRANCH_FORMAT}`,
    "refs/heads",
    "refs/remotes",
  ]);
  const branches: Branch[] = [];
  for (const line of stdout.split("\n")) {
    const [ref, name, head, symref, upstream] = line.split(FIELD);
    if (!ref || !name || symref) continue;
    const kind = ref.startsWith("refs/heads/") ? "local" : ref.startsWith("refs/remotes/") ? "remote" : null;
    if (!kind) continue;
    branches.push({ ref, name, kind, current: head === "*", upstream: upstream || null });
  }
  return branches;
}

export async function readBranches({
  directory,
}: RpcInput<typeof gitBranchesRpc>): Promise<RpcOutput<typeof gitBranchesRpc>> {
  const inside = await tryGit(directory, ["rev-parse", "--is-inside-work-tree"]);
  if (inside !== "true") {
    return { ok: false, error: "このワークスペースは Git リポジトリではありません。" };
  }
  try {
    return { ok: true, branches: await listBranches(directory) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `ブランチ一覧の取得に失敗しました: ${message}` };
  }
}

export async function readLog({
  directory,
  limit,
  selection,
}: RpcInput<typeof gitLogRpc>): Promise<RpcOutput<typeof gitLogRpc>> {
  const inside = await tryGit(directory, ["rev-parse", "--is-inside-work-tree"]);
  if (inside !== "true") {
    return { ok: false, error: "このワークスペースは Git リポジトリではありません。" };
  }
  const head = await tryGit(directory, ["rev-parse", "HEAD"]);
  if (!head) {
    return {
      ok: true,
      head: null,
      branch: null,
      remotes: [],
      commits: [],
      hasMore: false,
      missingRefs: [],
      fellBackToHead: false,
    };
  }
  const branch = await tryGit(directory, ["symbolic-ref", "--short", "-q", "HEAD"]);
  const remotes = ((await tryGit(directory, ["remote"])) ?? "").split("\n").filter(Boolean);
  // Fixed pseudo-options (server-defined, never client input). They must precede --end-of-options,
  // after which git treats every argument as a revision and rejects "--branches" as a bad revision.
  let revOptions: string[] = [];
  let revs: string[];
  let missingRefs: string[] = [];
  let fellBackToHead = false;
  if (selection.mode === "all") {
    revOptions = ["--branches", "--remotes", "--tags"];
    revs = ["HEAD"];
  } else if (selection.mode === "head") {
    revs = ["HEAD"];
  } else {
    // Only pass refs that git itself reports, so client input never reaches git as an option.
    let known: Set<string>;
    try {
      known = new Set((await listBranches(directory)).map((item) => item.ref));
    } catch {
      known = new Set();
    }
    const wanted = [...new Set(selection.refs)];
    revs = wanted.filter((ref) => known.has(ref));
    missingRefs = wanted.filter((ref) => !known.has(ref));
    if (revs.length === 0) {
      revs = ["HEAD"];
      fellBackToHead = true;
    }
  }
  try {
    const stdout = await git(directory, [
      "log",
      "--date-order",
      "--decorate=short",
      `--format=${FORMAT}`,
      `--max-count=${limit + 1}`,
      ...revOptions,
      "--end-of-options",
      ...revs,
      "--",
    ]);
    const commits = parseLog(stdout);
    const hasMore = commits.length > limit;
    return {
      ok: true,
      head,
      branch,
      remotes,
      commits: commits.slice(0, limit),
      hasMore,
      missingRefs,
      fellBackToHead,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[git-graph] git log failed:", message);
    return { ok: false, error: `git log に失敗しました: ${message}` };
  }
}
