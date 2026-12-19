import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useSettings } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { sidebarOptions } from "../shared/options";

const OVERFLOW_OPTIONS: { label: string; value: "truncate" | "wrap" }[] = [
  { label: "1 行で切り詰める", value: "truncate" },
  { label: "折り返す", value: "wrap" },
];

const TEXT_SCALE_OPTIONS: { label: string; value: "0.9" | "1" | "1.1" | "1.2" | "1.35" | "1.5" }[] = [
  { label: "90%", value: "0.9" },
  { label: "100%（標準）", value: "1" },
  { label: "110%", value: "1.1" },
  { label: "120%", value: "1.2" },
  { label: "135%", value: "1.35" },
  { label: "150%", value: "1.5" },
];

export function SettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(sidebarOptions);

  if (settings.status !== "ready") {
    return <Text style={{ color: theme.colors.foregroundMuted }}>読み込み中...</Text>;
  }
  const { values, revision } = settings;

  return (
    <View style={{ gap: 16 }}>
      <SettingsSection title="表示">
        <SettingsCard>
          <SettingsSwitch
            label="プロジェクトの非表示ボタンを表示"
            hint="見出しに目のアイコンを出し、プロジェクトをサイドバーから隠せるようにします。非表示にしたプロジェクトは一覧の一番下から戻せます。"
            value={values.showHideButton}
            onValueChange={(showHideButton) => void settings.save({ ...values, showHideButton }, revision)}
          />
          <SettingsSwitch
            label="ワークスペースに関連する PR を表示"
            hint="ワークスペースのブランチに対応する GitHub の PR を、状態（オープン・ドラフト・マージ済み・クローズ）の色つきで出します。デーモンのマシンで gh を実行します。"
            value={values.showPullRequests}
            onValueChange={(showPullRequests) => void settings.save({ ...values, showPullRequests }, revision)}
          />
          <SettingsSelect
            label="プロジェクト名"
            hint="幅に収まらないときに 1 行で切り詰めるか、折り返すかを選びます。"
            value={values.projectNameOverflow}
            options={OVERFLOW_OPTIONS}
            onValueChange={(projectNameOverflow) => void settings.save({ ...values, projectNameOverflow }, revision)}
          />
          <SettingsSelect
            label="ワークスペース名"
            hint="幅に収まらないときに 1 行で切り詰めるか、折り返すかを選びます。"
            value={values.workspaceNameOverflow}
            options={OVERFLOW_OPTIONS}
            onValueChange={(workspaceNameOverflow) => void settings.save({ ...values, workspaceNameOverflow }, revision)}
          />
          <SettingsSelect
            label="ブランチ名"
            hint="幅に収まらないときに 1 行で切り詰めるか、折り返すかを選びます。"
            value={values.branchOverflow}
            options={OVERFLOW_OPTIONS}
            onValueChange={(branchOverflow) => void settings.save({ ...values, branchOverflow }, revision)}
          />
          <SettingsSelect
            label="PR タイトル"
            hint="幅に収まらないときに 1 行で切り詰めるか、折り返すかを選びます。"
            value={values.pullRequestTitleOverflow}
            options={OVERFLOW_OPTIONS}
            onValueChange={(pullRequestTitleOverflow) => void settings.save({ ...values, pullRequestTitleOverflow }, revision)}
          />
          <SettingsSelect
            label="文字の大きさ"
            hint="サイドバーの文字の大きさです。"
            value={values.textScale}
            options={TEXT_SCALE_OPTIONS}
            onValueChange={(textScale) => void settings.save({ ...values, textScale }, revision)}
          />
        </SettingsCard>
      </SettingsSection>
      {settings.saveError ? <Text style={{ color: theme.colors.statusDanger }}>{String(settings.saveError)}</Text> : null}
    </View>
  );
}
