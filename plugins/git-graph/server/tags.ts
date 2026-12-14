import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { createTagRpc, deleteTagRpc, pushTagRpc } from "../shared/git";
import { git } from "./git";

// The plugin has no @types/node; the daemon runs on Node, so process exists at runtime.
declare const process: { env: Record<string, string | undefined> };

const NOT_REPO = "このワークスペースは Git リポジトリではありません。";
const PUSH_TIMEOUT = 60_000;

/** Strip credentials from URLs before git output is returned or logged. */
export function redact(text: string): string {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s@/]+@/gi, "$1***@");
}

/** Prefer the child's stderr over the generic "Command failed" message. */
function errorText(error: unknown): string {
  const stderr = (error as { stderr?: unknown } | null)?.stderr;
  const text =
    typeof stderr === "string" && stderr.trim()
      ? stderr.trim()
      : error instanceof Error
        ? error.message
        : String(error);
  return redact(text);
}

function fail(context: string, error: unknown): { ok: false; error: string } {
  const text = errorText(error);
  console.error(`[git-graph] ${context}:`, text);
  return { ok: false, error: text };
}

async function succeeds(cwd: string, args: string[]): Promise<boolean> {
  try {
    await git(cwd, args);
    return true;
  } catch {
    return false;
  }
}

async function isRepo(cwd: string): Promise<boolean> {
  try {
    return (await git(cwd, ["rev-parse", "--is-inside-work-tree"])).trim() === "true";
  } catch {
    return false;
  }
}

async function validCommit(cwd: string, commit: string): Promise<boolean> {
  if (!/^[0-9a-f]{40}$|^[0-9a-f]{64}$/.test(commit)) return false;
  return succeeds(cwd, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${commit}^{commit}`]);
}

async function validTagName(cwd: string, name: string): Promise<boolean> {
  // check-ref-format accepts a leading "-", which git would then read as an option.
  if (name.startsWith("-")) return false;
  return succeeds(cwd, ["check-ref-format", `refs/tags/${name}`]);
}

async function validRemote(cwd: string, remote: string): Promise<boolean> {
  if (!remote || remote.startsWith("-")) return false;
  try {
    return (await git(cwd, ["remote"])).split("\n").includes(remote);
  } catch {
    return false;
  }
}

function tagExists(cwd: string, name: string): Promise<boolean> {
  return succeeds(cwd, ["show-ref", "--verify", "--quiet", `refs/tags/${name}`]);
}

const badName = (name: string) => `タグ名「${name}」は使えません。`;
const badRemote = (remote: string) => `リモート「${remote}」が見つかりません。`;

async function pushRef(cwd: string, remote: string, refspec: string): Promise<void> {
  await git(cwd, ["push", "--end-of-options", remote, refspec], {
    timeout: PUSH_TIMEOUT,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
}

export async function createTag({
  directory,
  commit,
  name,
  message,
  pushTo,
}: RpcInput<typeof createTagRpc>): Promise<RpcOutput<typeof createTagRpc>> {
  if (!(await isRepo(directory))) return { ok: false, error: NOT_REPO };
  if (!(await validCommit(directory, commit))) return { ok: false, error: "コミットが見つかりません。" };
  if (!(await validTagName(directory, name))) return { ok: false, error: badName(name) };
  if (pushTo !== null && !(await validRemote(directory, pushTo))) {
    return { ok: false, error: badRemote(pushTo) };
  }
  if (await tagExists(directory, name)) return { ok: false, error: `タグ「${name}」は既に存在します。` };
  try {
    const body = message.trim();
    await git(
      directory,
      body
        ? ["tag", "-a", "-m", message, "--end-of-options", name, commit]
        : ["tag", "--end-of-options", name, commit],
    );
  } catch (error) {
    return fail("git tag failed", error);
  }
  if (pushTo === null) return { ok: true, pushError: null };
  try {
    await pushRef(directory, pushTo, `refs/tags/${name}:refs/tags/${name}`);
    return { ok: true, pushError: null };
  } catch (error) {
    const text = errorText(error);
    console.error("[git-graph] git push (new tag) failed:", text);
    return { ok: true, pushError: text };
  }
}

export async function deleteTag({
  directory,
  name,
  remote,
}: RpcInput<typeof deleteTagRpc>): Promise<RpcOutput<typeof deleteTagRpc>> {
  if (!(await isRepo(directory))) return { ok: false, error: NOT_REPO };
  if (!(await validTagName(directory, name))) return { ok: false, error: badName(name) };
  if (!(await tagExists(directory, name))) return { ok: false, error: `タグ「${name}」が見つかりません。` };
  if (remote !== null && !(await validRemote(directory, remote))) {
    return { ok: false, error: badRemote(remote) };
  }
  if (remote !== null) {
    try {
      await pushRef(directory, remote, `:refs/tags/${name}`);
    } catch (error) {
      const text = errorText(error);
      console.error("[git-graph] git push (delete tag) failed:", text);
      return { ok: false, error: `リモート (${remote}) からの削除に失敗しました: ${text}` };
    }
  }
  try {
    await git(directory, ["tag", "-d", "--end-of-options", name]);
    return { ok: true };
  } catch (error) {
    return fail("git tag -d failed", error);
  }
}

export async function pushTag({
  directory,
  name,
  remote,
}: RpcInput<typeof pushTagRpc>): Promise<RpcOutput<typeof pushTagRpc>> {
  if (!(await isRepo(directory))) return { ok: false, error: NOT_REPO };
  if (!(await validTagName(directory, name))) return { ok: false, error: badName(name) };
  if (!(await tagExists(directory, name))) return { ok: false, error: `タグ「${name}」が見つかりません。` };
  if (!(await validRemote(directory, remote))) return { ok: false, error: badRemote(remote) };
  try {
    await pushRef(directory, remote, `refs/tags/${name}:refs/tags/${name}`);
    return { ok: true };
  } catch (error) {
    return fail("git push failed", error);
  }
}
