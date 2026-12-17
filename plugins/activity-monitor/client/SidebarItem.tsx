import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Text } from "react-native";
import { SCREEN_ID } from "./ActivityScreen";
import { activityIcon } from "./icons";
import { blockingCount } from "./model";
import { SIDEBAR_INTERVAL_MS, useSnapshot } from "./useActivity";

export function ActivitySidebarItem({ currentScreen, openScreen, theme }: PluginSidebarItemProps) {
  const { data, error } = useSnapshot(SIDEBAR_INTERVAL_MS);
  const c = theme.colors;
  const style = { fontSize: 12, fontVariant: ["tabular-nums" as const] };

  let trailing = undefined;
  if (error) {
    trailing = (
      <Text accessibilityLabel="状態を取得できません" style={{ ...style, color: c.statusWarning }}>
        !
      </Text>
    );
  } else if (data) {
    const count = blockingCount(data);
    if (count > 0) {
      trailing = (
        <Text accessibilityLabel={`閉じると止まるもの ${count} 件`} style={{ ...style, color: c.statusWarning }}>
          {count}
        </Text>
      );
    }
  }
  return (
    <SidebarRow
      icon={activityIcon}
      label="稼働状況"
      active={currentScreen?.screenId === SCREEN_ID}
      onPress={() => openScreen({ screenId: SCREEN_ID })}
      trailing={trailing}
    />
  );
}
