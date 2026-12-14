import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { checkoutBranchRpc, createBranchRpc, deleteBranchRpc } from "../shared/git";
import { NOT_REPO, errorText, fail, isRepo, succeeds, validCommit } from "./common";
import { git, listBranches } from "./git";

const HEADS = "refs/heads/";
const REMOTES = "refs/remotes/";

async function validBranchName(cwd: string, name: string): Promise<boolean> {
  // check-ref-format accepts a leading "-", which git would then read as an option.
  if (!name || name.startsWith("-")) return false;
  return succeeds(cwd, ["check-ref-format", `${HEADS}${name}`]);
}

export async function createBranch({
  directory,
  commit,
  name,
  checkout,
}: RpcInput<typeof createBranchRpc>): Promise<RpcOutput<typeof createBranchRpc>> {
  if (!(await isRepo(directory))) return { ok: false, error: NOT_REPO };
  if (!(await validCommit(directory, commit))) return { ok: false, error: "コミットが見つかりません。" };
  if (!(await validBranchName(directory, name))) return { ok: false, error: `ブランチ名「${name}」は使えません。` };
  if (await succeeds(directory, ["show-ref", "--verify", "--quiet", `${HEADS}${name}`])) {
    return { ok: false, error: `ブランチ「${name}」は既に存在します。` };
  }
  try {
    await git(directory, ["branch", "--end-of-options", name, commit]);
  } catch (error) {
    return fail("git branch failed", error);
  }
  if (!checkout) return { ok: true, switchError: null };
  try {
    await git(directory, ["switch", "--end-of-options", name]);
    return { ok: true, switchError: null };
  } catch (error) {
    const text = errorText(error);
    console.error("[git-graph] git switch (new branch) failed:", text);
    return { ok: true, switchError: text };
  }
}

export async function checkoutBranch({
  directory,
  ref,
}: RpcInput<typeof checkoutBranchRpc>): Promise<RpcOutput<typeof checkoutBranchRpc>> {
  if (!(await isRepo(directory))) return { ok: false, error: NOT_REPO };
  let branches;
  try {
    branches = await listBranches(directory);
  } catch (error) {
    return fail("git for-each-ref failed", error);
  }
  // Only a ref that git itself reports is ever passed on.
  const target = branches.find((branch) => branch.ref === ref);
  if (!target) return { ok: false, error: "ブランチが見つかりません。" };
  if (target.current) return { ok: false, error: "既に現在のブランチです。" };

  try {
    if (target.kind === "local") {
      const name = target.ref.slice(HEADS.length);
      if (name.startsWith("-")) return { ok: false, error: `ブランチ名「${name}」は使えません。` };
      await git(directory, ["switch", "--end-of-options", name]);
      return { ok: true };
    }
    // Remote branch: make a tracking branch named after the part without the remote.
    let remotes: string[];
    try {
      remotes = (await git(directory, ["remote"])).split("\n").filter(Boolean);
    } catch (error) {
      return fail("git remote failed", error);
    }
    const rest = target.ref.slice(REMOTES.length);
    const remote = remotes
      .filter((item) => rest.startsWith(`${item}/`))
      .sort((a, b) => b.length - a.length)[0];
    if (!remote) return { ok: false, error: "リモートが見つかりません。" };
    const local = rest.slice(remote.length + 1);
    if (!(await validBranchName(directory, local))) {
      return { ok: false, error: `ブランチ名「${local}」は使えません。` };
    }
    if (branches.some((branch) => branch.ref === `${HEADS}${local}`)) {
      return { ok: false, error: `ローカルブランチ ${local} が既にあります。` };
    }
    // Spelled out with -c and the full ref so a local branch such as "origin/x" cannot make it ambiguous.
    await git(directory, ["switch", "-c", local, "--track", "--end-of-options", target.ref]);
    return { ok: true };
  } catch (error) {
    return fail("git switch failed", error);
  }
}

export async function deleteBranch({
  directory,
  name,
  force,
}: RpcInput<typeof deleteBranchRpc>): Promise<RpcOutput<typeof deleteBranchRpc>> {
  if (!(await isRepo(directory))) return { ok: false, error: NOT_REPO };
  let branches;
  try {
    branches = await listBranches(directory);
  } catch (error) {
    return fail("git for-each-ref failed", error);
  }
  const target = branches.find((branch) => branch.kind === "local" && branch.ref === `${HEADS}${name}`);
  if (!target) return { ok: false, error: `ブランチ「${name}」が見つかりません。` };
  if (target.current) return { ok: false, error: "現在のブランチは削除できません。" };
  try {
    await git(directory, ["branch", force ? "-D" : "-d", "--end-of-options", name]);
    return { ok: true };
  } catch (error) {
    return fail("git branch -d failed", error);
  }
}
