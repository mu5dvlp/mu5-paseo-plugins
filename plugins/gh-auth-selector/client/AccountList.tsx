import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useMemo } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import type { GhAccount } from "../shared/gh";
import { useAuthState, useSwitchAccount } from "./useAuth";

interface Props {
  theme: PluginTheme;
  compact: boolean;
  /** 切り替え成功時に呼ばれる (ポップオーバーを閉じるなど)。 */
  onSwitched?: () => void;
}

const LOGIN_COMMAND = "gh auth login";

export function AccountList({ theme, compact, onSwitched }: Props) {
  const { query, data } = useAuthState();
  const switchAccount = useSwitchAccount();
  const toast = useToast();
  const c = theme.colors;

  const styles = useMemo(
    () => ({
      root: { gap: 12, minWidth: compact ? undefined : 280 },
      hostTitle: { color: c.foregroundMuted, fontSize: 12, fontWeight: "600" as const, marginBottom: 4 },
      row: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 10,
        paddingVertical: compact ? 12 : 8,
        paddingHorizontal: 10,
        borderRadius: 8,
      },
      login: { color: c.foreground, fontSize: 14, flexShrink: 1 },
      meta: { color: c.foregroundMuted, fontSize: 12 },
      error: { color: c.statusDanger, fontSize: 13 },
      muted: { color: c.foregroundMuted, fontSize: 13 },
      footer: {
        flexDirection: "row" as const,
        gap: 8,
        borderTopWidth: 1,
        borderTopColor: c.border,
        paddingTop: 10,
        flexWrap: "wrap" as const,
      },
      button: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        paddingVertical: 6,
        paddingHorizontal: 10,
        borderRadius: 6,
        backgroundColor: c.surface2,
      },
      buttonText: { color: c.foreground, fontSize: 13 },
    }),
    [c, compact],
  );

  const groups = useMemo(() => {
    const map = new Map<string, GhAccount[]>();
    for (const account of data?.accounts ?? []) {
      map.set(account.host, [...(map.get(account.host) ?? []), account]);
    }
    return [...map.entries()];
  }, [data]);

  async function select(account: GhAccount) {
    if (account.active || switchAccount.isPending) return;
    try {
      await switchAccount.mutateAsync({ host: account.host, login: account.login });
      toast.show(`${account.login}@${account.host} に切り替えました`, { variant: "success" });
      onSwitched?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <View style={styles.root}>
      {query.isLoading && !data ? <ActivityIndicator color={c.foregroundMuted} /> : null}
      {data?.error ? <Text style={styles.error}>{data.error}</Text> : null}
      {data && !data.error && data.accounts.length === 0 ? (
        <Text style={styles.muted}>gh にログイン済みのアカウントがありません。</Text>
      ) : null}

      {groups.map(([host, accounts]) => (
        <View key={host}>
          <Text style={styles.hostTitle}>{host}</Text>
          {accounts.map((account) => {
            const pending =
              switchAccount.isPending &&
              switchAccount.variables?.host === account.host &&
              switchAccount.variables?.login === account.login;
            const healthy = account.state === "success";
            return (
              <Pressable
                key={`${account.host}/${account.login}`}
                accessibilityRole="button"
                accessibilityState={{ selected: account.active, disabled: account.active }}
                accessibilityLabel={`${account.login}@${account.host}${account.active ? " (アクティブ)" : " に切り替え"}`}
                onPress={() => select(account)}
                style={({ pressed }) => [
                  styles.row,
                  { backgroundColor: account.active ? c.surface2 : pressed ? c.surface1 : "transparent" },
                ]}
              >
                <Icon
                  name={account.active ? "CircleCheck" : "Circle"}
                  size={16}
                  color={account.active ? c.accent : c.foregroundMuted}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.login} numberOfLines={1}>
                    {account.login}
                  </Text>
                  <Text style={styles.meta} numberOfLines={1}>
                    {[account.tokenSource, account.gitProtocol].filter(Boolean).join(" · ")}
                  </Text>
                </View>
                {!healthy ? <Icon name="TriangleAlert" size={16} color={c.statusWarning} /> : null}
                {pending ? <ActivityIndicator size="small" color={c.foregroundMuted} /> : null}
              </Pressable>
            );
          })}
        </View>
      ))}

      <View style={styles.footer}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="認証状態を再取得"
          onPress={() => query.refetch()}
          style={styles.button}
        >
          <Icon name="RefreshCw" size={14} color={c.foreground} />
          <Text style={styles.buttonText}>再取得</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${LOGIN_COMMAND} をコピー`}
          onPress={async () => {
            try {
              await copyText(LOGIN_COMMAND);
              toast.show(`「${LOGIN_COMMAND}」をコピーしました。ターミナルで実行してください`, {
                variant: "info",
                durationMs: 3500,
              });
            } catch {
              toast.error("コピーできませんでした");
            }
          }}
          style={styles.button}
        >
          <Icon name="Plus" size={14} color={c.foreground} />
          <Text style={styles.buttonText}>別アカウントでログイン</Text>
        </Pressable>
      </View>
    </View>
  );
}
