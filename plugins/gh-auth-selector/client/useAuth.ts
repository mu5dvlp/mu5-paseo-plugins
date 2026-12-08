import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { activeAccountOf, authStatusRpc, authSwitchRpc, ghSettings, primaryHost } from "../shared/gh";

export const AUTH_QUERY_KEY = ["ghAuth", "status"] as const;

/** gh の認証状態。設定の間隔で定期再取得し、フォーカス復帰時にも再取得する。 */
export function useAuthState() {
  const fetchStatus = useRpc(authStatusRpc);
  const settings = useSettings(ghSettings);
  const intervalSeconds = settings.status === "ready" ? settings.values.refreshIntervalSeconds : 30;
  const query = useQuery({
    queryKey: AUTH_QUERY_KEY,
    queryFn: () => fetchStatus({}),
    refetchInterval: intervalSeconds > 0 ? intervalSeconds * 1000 : false,
    refetchOnWindowFocus: true,
    staleTime: 5_000,
  });
  const data = query.data;
  const host = data ? primaryHost(data.accounts, data.hostname) : undefined;
  const active = data ? activeAccountOf(data.accounts, host) : undefined;
  return { query, data, host, active };
}

export function useSwitchAccount() {
  const switchAccount = useRpc(authSwitchRpc);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: switchAccount,
    onSuccess: (state) => queryClient.setQueryData(AUTH_QUERY_KEY, state),
  });
}

/** サイドバーなどに出す短いラベル。 */
export function accountLabel(
  data: { accounts: unknown[]; error?: string; showHostname: boolean } | undefined,
  active: { login: string; host: string; state: string } | undefined,
  loading: boolean,
): string {
  if (loading && !data) return "gh: 読み込み中…";
  if (data?.error) return "gh: エラー";
  if (!data || data.accounts.length === 0) return "gh: 未ログイン";
  if (!active) return "gh: アクティブなし";
  return data.showHostname ? `${active.login}@${active.host}` : active.login;
}
