import type {
  PluginPopoverProps,
  PluginScreenProps,
  PluginSidebarItemProps,
  PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import { useSettings } from "@getpaseo/plugin/client";
import {
  ScrollView,
  SettingsCard,
  SettingsInput,
  SettingsSection,
  SettingsSwitch,
  SidebarRow,
} from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Text, View } from "react-native";
import { ghSettings } from "../shared/gh";
import { AccountList } from "./AccountList";
import { githubIcon } from "./icons";
import { AUTH_QUERY_KEY, accountLabel, useAuthState } from "./useAuth";

export const SCREEN_ID = "accounts";

export function AccountsPopover({ theme, layout, close }: PluginPopoverProps) {
  return (
    <View style={{ padding: 4 }}>
      <AccountList theme={theme} compact={layout.compact} onSwitched={close} />
    </View>
  );
}

export function AccountsScreen({ theme, layout }: PluginScreenProps) {
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 16 : 24, gap: 16, maxWidth: 640 }}
    >
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>
        gh CLI のアクティブアカウントを切り替えます (gh auth switch)。gh auth setup-git
        済みの環境では、git の push / pull に使われる認証情報も切り替わります。
      </Text>
      <AccountList theme={theme} compact={layout.compact} />
    </ScrollView>
  );
}

export function AccountSidebarItem({ currentScreen, openPopover, theme }: PluginSidebarItemProps) {
  const { query, data, active } = useAuthState();
  const label = accountLabel(data, active, query.isLoading);
  const warn = !!data?.error || (active ? active.state !== "success" : false);
  return (
    <SidebarRow
      icon={githubIcon}
      label={label}
      active={currentScreen?.screenId === SCREEN_ID}
      onPress={() => openPopover(AccountsPopover)}
      trailing={
        warn ? <Text style={{ color: theme.colors.statusWarning, fontSize: 12 }}>!</Text> : undefined
      }
    />
  );
}

export function SettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(ghSettings);
  const queryClient = useQueryClient();
  const ready = settings.status === "ready";
  const revision = ready ? settings.revision : "";
  const values = ready ? settings.values : undefined;

  // 設定が変わったら認証状態を取り直す。
  const lastRevision = useRef(revision);
  useEffect(() => {
    if (revision && lastRevision.current && revision !== lastRevision.current) {
      void queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEY });
    }
    lastRevision.current = revision;
  }, [revision, queryClient]);

  // 入力欄はキー入力ごとに保存すると revision が競合するため、まとめて遅延保存する。
  const latest = useRef({ values, revision, save: settings.save });
  latest.current = { values, revision, save: settings.save };
  const pending = useRef<Partial<NonNullable<typeof values>>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  if (!values) return null;

  const save = (patch: Partial<typeof values>) =>
    settings.save({ ...values, ...pending.current, ...patch }, revision);
  const saveLater = (patch: Partial<typeof values>) => {
    pending.current = { ...pending.current, ...patch };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const { values: v, revision: r, save: doSave } = latest.current;
      if (!v) return;
      const next = { ...v, ...pending.current };
      pending.current = {};
      void doSave(next, r);
    }, 600);
  };

  return (
    <View style={{ gap: 16 }}>
      <SettingsSection title="gh">
        <SettingsCard>
          <SettingsInput
            label="gh のパス"
            hint="空の場合は PATH と一般的なインストール先 (/opt/homebrew/bin など) から自動検出します。"
            placeholder="/opt/homebrew/bin/gh"
            initialValue={values.ghPath}
            onChangeText={(ghPath) => saveLater({ ghPath: ghPath.trim() })}
          />
          <SettingsInput
            label="対象ホスト"
            hint="例: github.com。空の場合は gh が把握しているすべてのホストを対象にします。"
            placeholder="github.com"
            initialValue={values.hostname}
            onChangeText={(hostname) => saveLater({ hostname: hostname.trim() })}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="表示">
        <SettingsCard>
          <SettingsSwitch
            label="ホスト名を表示"
            hint="サイドバーのアカウント名の後ろにホスト名を表示します (例: monalisa@github.com)。"
            value={values.showHostname}
            onValueChange={(showHostname) => void save({ showHostname })}
          />
          <SettingsInput
            label="再取得間隔 (秒)"
            hint="ターミナルで gh auth switch した場合に追従するための定期再取得。0 で無効。"
            placeholder="30"
            initialValue={String(values.refreshIntervalSeconds)}
            onChangeText={(text) => {
              const n = Number.parseInt(text, 10);
              if (Number.isFinite(n) && n >= 0) saveLater({ refreshIntervalSeconds: n });
            }}
          />
        </SettingsCard>
      </SettingsSection>
      {settings.saveError ? <Text style={{ color: theme.colors.statusDanger }}>{String(settings.saveError)}</Text> : null}
    </View>
  );
}
