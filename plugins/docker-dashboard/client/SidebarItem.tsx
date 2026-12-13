import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Text } from "react-native";
import { SCREEN_ID } from "./DockerScreen";
import { runningCount } from "./filter";
import { dockerIcon } from "./icons";
import { useOverview } from "./useDocker";

export function DockerSidebarItem({ currentScreen, openScreen, theme }: PluginSidebarItemProps) {
  const { data, error } = useOverview(true);
  const c = theme.colors;
  const style = { fontSize: 12, fontVariant: ["tabular-nums" as const] };

  let trailing = undefined;
  if (error) {
    trailing = (
      <Text accessibilityLabel="Docker に接続できません" style={{ ...style, color: c.statusWarning }}>
        !
      </Text>
    );
  } else if (data) {
    const count = runningCount(data);
    if (count > 0) {
      trailing = (
        <Text accessibilityLabel={`実行中のコンテナ ${count} 個`} style={{ ...style, color: c.foregroundMuted }}>
          {count}
        </Text>
      );
    }
  }
  return (
    <SidebarRow
      icon={dockerIcon}
      label="Docker"
      active={currentScreen?.screenId === SCREEN_ID}
      onPress={() => openScreen({ screenId: SCREEN_ID })}
      trailing={trailing}
    />
  );
}
