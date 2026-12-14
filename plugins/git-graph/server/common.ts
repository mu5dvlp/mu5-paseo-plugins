import { git } from "./git";

// The plugin has no @types/node; the daemon runs on Node, so process exists at runtime.
declare const process: { env: Record<string, string | undefined> };

export const NOT_REPO = "このワークスペースは Git リポジトリではありません。";

/** The daemon's environment plus extras. execCommand replaces env instead of extending it. */
export function envWith(extra: Record<string, string>): Record<string, string | undefined> {
  return { ...process.env, ...extra };
}

/** Strip credentials from URLs before git output is returned or logged. */
export function redact(text: string): string {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s@/]+@/gi, "$1***@");
}

/** Prefer the child's stderr over the generic "Command failed" message. */
export function errorText(error: unknown): string {
  const stderr = (error as { stderr?: unknown } | null)?.stderr;
  const text =
    typeof stderr === "string" && stderr.trim()
      ? stderr.trim()
      : error instanceof Error
        ? error.message
        : String(error);
  return redact(text);
}

export function fail(context: string, error: unknown): { ok: false; error: string } {
  const text = errorText(error);
  console.error(`[git-graph] ${context}:`, text);
  return { ok: false, error: text };
}

export async function succeeds(cwd: string, args: string[]): Promise<boolean> {
  try {
    await git(cwd, args);
    return true;
  } catch {
    return false;
  }
}

export async function isRepo(cwd: string): Promise<boolean> {
  try {
    return (await git(cwd, ["rev-parse", "--is-inside-work-tree"])).trim() === "true";
  } catch {
    return false;
  }
}

export async function validCommit(cwd: string, commit: string): Promise<boolean> {
  if (!/^[0-9a-f]{40}$|^[0-9a-f]{64}$/.test(commit)) return false;
  return succeeds(cwd, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${commit}^{commit}`]);
}
