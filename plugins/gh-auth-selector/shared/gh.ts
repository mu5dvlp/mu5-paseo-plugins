import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** gh が把握している 1 アカウント分の認証状態 (`gh auth status --json hosts` の 1 要素)。 */
export const ghAccountSchema = z.object({
  host: z.string(),
  login: z.string(),
  active: z.boolean(),
  /** 'success' 以外はトークンに問題がある。 */
  state: z.string(),
  tokenSource: z.string().optional(),
  scopes: z.string().optional(),
  gitProtocol: z.string().optional(),
});
export type GhAccount = z.infer<typeof ghAccountSchema>;

export const authStateSchema = z.object({
  accounts: z.array(ghAccountSchema),
  /** gh が見つからない・実行に失敗したなどのエラー。トークンは含まない。 */
  error: z.string().optional(),
  /** 設定で絞り込まれた対象ホスト (空ならすべて)。 */
  hostname: z.string(),
  showHostname: z.boolean(),
});
export type AuthState = z.infer<typeof authStateSchema>;

export const authStatusRpc = defineRpc({
  name: "gh-auth.status",
  input: z.object({}),
  output: authStateSchema,
});

export const authSwitchRpc = defineRpc({
  name: "gh-auth.switch",
  input: z.object({ host: z.string().min(1), login: z.string().min(1) }),
  output: authStateSchema,
});

export const ghSettings = defineSettings({
  id: "gh",
  scope: "host",
  version: 1,
  schema: z.object({
    /** gh 実行ファイルのパス。空なら PATH と一般的なインストール先から自動検出。 */
    ghPath: z.string().default(""),
    /** 対象ホスト名 (例: github.com)。空なら gh が把握しているすべてのホスト。 */
    hostname: z.string().default(""),
    /** サイドバーのアカウント名の後ろにホスト名を表示する。 */
    showHostname: z.boolean().default(false),
    /** 認証状態の定期再取得間隔 (秒)。0 で無効。 */
    refreshIntervalSeconds: z.number().int().min(0).default(30),
  }),
});

/** ホスト → アクティブ優先 → ログイン名で安定ソート。 */
export function sortAccounts(accounts: readonly GhAccount[]): GhAccount[] {
  return [...accounts].sort((a, b) => {
    if (a.host !== b.host) return a.host.localeCompare(b.host);
    if (a.active !== b.active) return a.active ? -1 : 1;
    return a.login.localeCompare(b.login);
  });
}

/** 代表ホスト: 設定値 → github.com → 最初のホスト。 */
export function primaryHost(accounts: readonly GhAccount[], configuredHost: string): string | undefined {
  const hosts = [...new Set(accounts.map((a) => a.host))];
  if (configuredHost && hosts.includes(configuredHost)) return configuredHost;
  if (hosts.includes("github.com")) return "github.com";
  return hosts[0];
}

export function activeAccountOf(accounts: readonly GhAccount[], host: string | undefined): GhAccount | undefined {
  return accounts.find((a) => a.host === host && a.active);
}
