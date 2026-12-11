import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { useSettings } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Text } from "react-native";
import { dashboardSettings, totalCount } from "../shared/alerts";
import { SCREEN_ID } from "./AlertsScreen";
import { formatBadgeCount } from "./filter";
import { dependabotIcon } from "./icons";
import { useOverview } from "./useDashboard";

export function DashboardSidebarItem({ currentScreen, openScreen, theme }: PluginSidebarItemProps) {
  const { data } = useOverview();
  const settings = useSettings(dashboardSettings);
  const severity = settings.status === "ready" ? settings.values.badgeSeverity : "low";
  const counts = data?.snapshot?.counts;
  const c = theme.colors;
  const style = { fontSize: 12, fontVariant: ["tabular-nums" as const] };

  let trailing = undefined;
  if (counts && severity !== "none") {
    const count = totalCount(counts, severity);
    if (count > 0) {
      trailing = (
        <Text
          accessibilityLabel={`未対応のアラート ${count} 件`}
          style={{ ...style, color: counts.critical + counts.high > 0 ? c.statusDanger : c.foregroundMuted }}
        >
          {formatBadgeCount(count)}
        </Text>
      );
    }
  } else if (!counts && data?.error) {
    trailing = (
      <Text accessibilityLabel="取得に失敗しました" style={{ ...style, color: c.statusWarning }}>
        !
      </Text>
    );
  }
  return (
    <SidebarRow
      icon={dependabotIcon}
      label="Dependabot"
      active={currentScreen?.screenId === SCREEN_ID}
      onPress={() => openScreen({ screenId: SCREEN_ID })}
      trailing={trailing}
    />
  );
}
