import type { GhAccount } from "../shared/gh";

/**
 * `gh auth status --json hosts` の出力をパースする。
 * { "hosts": { "github.com": [ { "state": "success", "active": true, ... } ] } }
 */
export function parseAuthStatusJson(stdout: string): GhAccount[] {
  const parsed: unknown = JSON.parse(stdout);
  const hosts = (parsed as { hosts?: unknown } | null)?.hosts;
  if (!hosts || typeof hosts !== "object") {
    throw new Error("gh auth status --json の出力に hosts フィールドがありません。");
  }
  const accounts: GhAccount[] = [];
  for (const [host, entries] of Object.entries(hosts as Record<string, unknown>)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      const record = entry as Record<string, unknown>;
      const login = asString(record.login);
      if (!login) continue;
      accounts.push({
        host: asString(record.host) ?? host,
        login,
        active: record.active === true,
        state: asString(record.state) ?? "unknown",
        tokenSource: asString(record.tokenSource),
        scopes: asString(record.scopes),
        gitProtocol: asString(record.gitProtocol),
      });
    }
  }
  return accounts;
}

// "  ✓ Logged in to github.com account monalisa (keyring)" / 古い gh は "as monalisa"
const HEADER_PATTERN = /^\s*\S?\s*(Logged in to|Failed to log in to)\s+(\S+)\s+(?:account|as)\s+([^\s(]+)/;
const DETAIL_PATTERN = /^\s*-\s*([^:]+):\s*(.*)$/;
const TOKEN_SOURCE_PATTERN = /\(([^)]+)\)\s*$/;

/** `--json` 非対応の古い gh 向けに、テキスト出力 (stdout + stderr) をパースする。 */
export function parseAuthStatusText(output: string): GhAccount[] {
  const accounts: GhAccount[] = [];
  let current: GhAccount | undefined;
  for (const line of output.split(/\r?\n/)) {
    const header = HEADER_PATTERN.exec(line);
    if (header) {
      current = {
        host: header[2],
        login: header[3],
        active: false,
        state: header[1] === "Logged in to" ? "success" : "error",
        tokenSource: TOKEN_SOURCE_PATTERN.exec(line)?.[1],
      };
      accounts.push(current);
      continue;
    }
    if (!current) continue;
    const detail = DETAIL_PATTERN.exec(line);
    if (!detail) continue;
    const key = detail[1].trim();
    const value = detail[2].trim();
    if (key === "Active account") current.active = value === "true";
    else if (key === "Git operations protocol") current.gitProtocol = value;
    else if (key === "Token scopes") current.scopes = value.replace(/'/g, "");
  }
  // 古い gh は "Active account" 行を出さない。ホストに 1 件だけならアクティブとみなす。
  for (const host of new Set(accounts.map((a) => a.host))) {
    const onHost = accounts.filter((a) => a.host === host);
    if (onHost.length === 1) onHost[0].active = true;
  }
  return accounts;
}

/** ログやエラーに出す文字列からトークンらしきものを伏せる。 */
export function redactSecrets(text: string): string {
  return text
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{20,})\b/g, "gh*_***")
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, "github_pat_***")
    .replace(/(token[:=]\s*)\S+/gi, "$1***");
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}
