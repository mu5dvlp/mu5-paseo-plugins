import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type {
  addRemoteRpc,
  fetchRemoteRpc,
  gitRemotesRpc,
  removeRemoteRpc,
  renameRemoteRpc,
  setRemoteUrlRpc,
} from "../shared/git";
import { NOT_REPO, envWith, errorText, fail, isRepo, succeeds } from "./common";
import { git } from "./git";

const FETCH_TIMEOUT = 120_000;
const RENAME_TIMEOUT = 60_000;

async function listRemoteNames(cwd: string): Promise<string[]> {
  return (await git(cwd, ["remote"])).split("\n").filter((line) => line !== "");
}

async function validNewName(cwd: string, name: string): Promise<boolean> {
  // git accepts "remote add -x url" after --end-of-options, so reject a leading "-" ourselves.
  if (!name || name.startsWith("-")) return false;
  return succeeds(cwd, ["check-ref-format", `refs/remotes/${name}/x`]);
}

/** Trimmed URL, or null when it must not be passed to git. */
function cleanUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith("-")) return null;
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return null;
  // Remote helpers (ext::sh -c ...) can run commands on fetch.
  if (/^[A-Za-z0-9][A-Za-z0-9+.-]*::/.test(trimmed)) return null;
  return trimmed;
}

function maskUrl(url: string): { text: string; masked: boolean } {
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)(.*)$/s.exec(url);
  if (!match) return { text: url, masked: false };
  const [, scheme, authority, rest] = match;
  const at = authority.lastIndexOf("@");
  if (at < 0) return { text: url, masked: false };
  const userinfo = authority.slice(0, at);
  const host = authority.slice(at + 1);
  const isHttp = /^https?$/i.test(scheme);
  if (isHttp) return { text: `${scheme}://***@${host}${rest}`, masked: true };
  const colon = userinfo.indexOf(":");
  if (colon < 0) return { text: url, masked: false };
  return { text: `${scheme}://${userinfo.slice(0, colon)}:***@${host}${rest}`, masked: true };
}

function runFetch(cwd: string, name: string): Promise<string> {
  return git(cwd, ["fetch", "--end-of-options", name], {
    timeout: FETCH_TIMEOUT,
    env: envWith({ GIT_TERMINAL_PROMPT: "0" }),
  });
}

async function readUrl(cwd: string, args: string[]): Promise<string | null> {
  try {
    const line = (await git(cwd, args)).split("\n").find((l) => l.trim() !== "");
    return line ? line.trim() : null;
  } catch {
    return null;
  }
}

const notFound = (name: string) => `リモート「${name}」が見つかりません。`;
const badName = (name: string) => `リモート名「${name}」は使えません。`;
const exists = (name: string) => `リモート「${name}」は既に存在します。`;
const BAD_URL = "この URL は使えません。";

export async function readRemotes({
  directory,
}: RpcInput<typeof gitRemotesRpc>): Promise<RpcOutput<typeof gitRemotesRpc>> {
  if (!(await isRepo(directory))) return { ok: false, error: NOT_REPO };
  let names: string[];
  try {
    names = await listRemoteNames(directory);
  } catch (error) {
    return fail("git remote failed", error);
  }
  const remotes = await Promise.all(
    names.map(async (name) => {
      const [rawUrl, rawPush] = await Promise.all([
        readUrl(directory, ["remote", "get-url", "--end-of-options", name]),
        readUrl(directory, ["remote", "get-url", "--push", "--end-of-options", name]),
      ]);
      const url = rawUrl === null ? null : maskUrl(rawUrl);
      const push = rawPush === null || rawPush === rawUrl ? null : maskUrl(rawPush);
      return {
        name,
        url: url ? url.text : null,
        pushUrl: push ? push.text : null,
        masked: Boolean(url?.masked || push?.masked),
      };
    }),
  );
  return { ok: true, remotes };
}

export async function addRemote({
  directory,
  name,
  url,
  fetch,
}: RpcInput<typeof addRemoteRpc>): Promise<RpcOutput<typeof addRemoteRpc>> {
  if (!(await isRepo(directory))) return { ok: false, error: NOT_REPO };
  if (!(await validNewName(directory, name))) return { ok: false, error: badName(name) };
  const clean = cleanUrl(url);
  if (clean === null) return { ok: false, error: BAD_URL };
  try {
    if ((await listRemoteNames(directory)).includes(name)) return { ok: false, error: exists(name) };
    await git(directory, ["remote", "add", "--end-of-options", name, clean]);
  } catch (error) {
    return fail("git remote add failed", error);
  }
  if (!fetch) return { ok: true, fetchError: null };
  try {
    await runFetch(directory, name);
    return { ok: true, fetchError: null };
  } catch (error) {
    const text = errorText(error);
    console.error("[git-graph] git fetch (new remote) failed:", text);
    return { ok: true, fetchError: text };
  }
}

export async function removeRemote({
  directory,
  name,
}: RpcInput<typeof removeRemoteRpc>): Promise<RpcOutput<typeof removeRemoteRpc>> {
  if (!(await isRepo(directory))) return { ok: false, error: NOT_REPO };
  try {
    if (!(await listRemoteNames(directory)).includes(name)) return { ok: false, error: notFound(name) };
    await git(directory, ["remote", "remove", "--end-of-options", name]);
    return { ok: true };
  } catch (error) {
    return fail("git remote remove failed", error);
  }
}

export async function renameRemote({
  directory,
  name,
  newName,
}: RpcInput<typeof renameRemoteRpc>): Promise<RpcOutput<typeof renameRemoteRpc>> {
  if (!(await isRepo(directory))) return { ok: false, error: NOT_REPO };
  let names: string[];
  try {
    names = await listRemoteNames(directory);
  } catch (error) {
    return fail("git remote failed", error);
  }
  if (!names.includes(name)) return { ok: false, error: notFound(name) };
  if (!(await validNewName(directory, newName))) return { ok: false, error: badName(newName) };
  if (names.includes(newName)) return { ok: false, error: exists(newName) };
  try {
    await git(directory, ["remote", "rename", "--end-of-options", name, newName], {
      timeout: RENAME_TIMEOUT,
    });
    return { ok: true };
  } catch (error) {
    return fail("git remote rename failed", error);
  }
}

export async function setRemoteUrl({
  directory,
  name,
  url,
}: RpcInput<typeof setRemoteUrlRpc>): Promise<RpcOutput<typeof setRemoteUrlRpc>> {
  if (!(await isRepo(directory))) return { ok: false, error: NOT_REPO };
  try {
    if (!(await listRemoteNames(directory)).includes(name)) return { ok: false, error: notFound(name) };
  } catch (error) {
    return fail("git remote failed", error);
  }
  const clean = cleanUrl(url);
  if (clean === null) return { ok: false, error: BAD_URL };
  try {
    await git(directory, ["remote", "set-url", "--end-of-options", name, clean]);
    return { ok: true };
  } catch (error) {
    return fail("git remote set-url failed", error);
  }
}

export async function fetchRemote({
  directory,
  name,
}: RpcInput<typeof fetchRemoteRpc>): Promise<RpcOutput<typeof fetchRemoteRpc>> {
  if (!(await isRepo(directory))) return { ok: false, error: NOT_REPO };
  try {
    if (!(await listRemoteNames(directory)).includes(name)) return { ok: false, error: notFound(name) };
    await runFetch(directory, name);
    return { ok: true };
  } catch (error) {
    return fail("git fetch failed", error);
  }
}
