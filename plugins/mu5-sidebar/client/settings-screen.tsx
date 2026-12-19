import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useSettings } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { sidebarOptions } from "../shared/options";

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
            label="長い名前"
            hint="プロジェクト名とワークスペース名が幅に収まらないときの表示です。"
            value={values.textOverflow}
            options={[
              { label: "1 行で切り詰める", value: "truncate" },
              { label: "折り返す", value: "wrap" },
            ]}
            onValueChange={(textOverflow) => void settings.save({ ...values, textOverflow }, revision)}
          />
        </SettingsCard>
      </SettingsSection>
      {settings.saveError ? <Text style={{ color: theme.colors.statusDanger }}>{String(settings.saveError)}</Text> : null}
    </View>
  );
}
