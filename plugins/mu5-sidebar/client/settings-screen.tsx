import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useSettings } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, SettingsSwitch } from "@getpaseo/plugin/client/ui";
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
        </SettingsCard>
      </SettingsSection>
      {settings.saveError ? <Text style={{ color: theme.colors.statusDanger }}>{String(settings.saveError)}</Text> : null}
    </View>
  );
}
