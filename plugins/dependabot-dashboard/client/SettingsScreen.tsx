import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useSettings } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsInput, SettingsSection, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Text, View } from "react-native";
import { dashboardSettings, type DashboardSettings } from "../shared/alerts";
import { OVERVIEW_KEY } from "./useDashboard";

const BADGE_OPTIONS: readonly { label: string; value: DashboardSettings["badgeSeverity"] }[] = [
  { label: "すべて", value: "low" },
  { label: "中以上", value: "moderate" },
  { label: "高以上", value: "high" },
  { label: "緊急のみ", value: "critical" },
  { label: "表示しない", value: "none" },
];

export function SettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(dashboardSettings);
  const queryClient = useQueryClient();
  const ready = settings.status === "ready";
  const revision = ready ? settings.revision : "";
  const values = ready ? settings.values : undefined;

  // 保存されたら取得状態を取り直す (gh のパスやアーカイブの扱いが変わるため)。
  const lastRevision = useRef(revision);
  useEffect(() => {
    if (revision && lastRevision.current && revision !== lastRevision.current) {
      void queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
    }
    lastRevision.current = revision;
  }, [revision, queryClient]);

  // 入力欄はキー入力ごとに保存すると revision が競合するため、まとめて遅延保存する。
  const latest = useRef({ values, revision, save: settings.save });
  latest.current = { values, revision, save: settings.save };
  const pending = useRef<Partial<NonNullable<typeof values>>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current ?? 0), []);

  if (!values) return null;

  const save = (patch: Partial<NonNullable<typeof values>>) =>
    settings.save({ ...values, ...pending.current, ...patch }, revision);
  const saveLater = (patch: Partial<NonNullable<typeof values>>) => {
    pending.current = { ...pending.current, ...patch };
    clearTimeout(timer.current ?? 0);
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
      <SettingsSection title="取得">
        <SettingsCard>
          <SettingsInput
            label="gh のパス"
            hint="空の場合は PATH と一般的なインストール先 (/opt/homebrew/bin など) から自動検出します。"
            placeholder="/opt/homebrew/bin/gh"
            initialValue={values.ghPath}
            onChangeText={(ghPath) => saveLater({ ghPath: ghPath.trim() })}
          />
          <SettingsInput
            label="自動更新の間隔 (分)"
            hint="0 で自動更新しません。"
            placeholder="30"
            initialValue={String(values.refreshIntervalMinutes)}
            onChangeText={(text) => {
              const n = Number.parseInt(text, 10);
              if (Number.isFinite(n) && n >= 0) saveLater({ refreshIntervalMinutes: n });
            }}
          />
          <SettingsSwitch
            label="アーカイブ済みも含める"
            hint="アーカイブされたリポジトリのアラートも一覧に出します。"
            value={values.includeArchived}
            onValueChange={(includeArchived) => void save({ includeArchived })}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="表示">
        <SettingsCard>
          <SettingsSelect
            label="サイドバーの件数"
            hint="件数に含める深刻度の下限です。"
            value={values.badgeSeverity}
            options={BADGE_OPTIONS}
            onValueChange={(badgeSeverity) => void save({ badgeSeverity })}
          />
        </SettingsCard>
      </SettingsSection>
      {settings.saveError ? <Text style={{ color: theme.colors.statusDanger }}>{String(settings.saveError)}</Text> : null}
    </View>
  );
}
