import type { PluginClientContext } from "@getpaseo/plugin/client";
import { AlertsScreen, SCREEN_ID } from "./client/AlertsScreen";
import { dependabotIcon } from "./client/icons";
import { DashboardSidebarItem } from "./client/SidebarItem";
import { SettingsScreen } from "./client/SettingsScreen";

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addScreen({ id: SCREEN_ID, title: "Dependabot アラート", Component: AlertsScreen }),
    client.addSidebarHeaderItem({ id: "dependabot", title: "Dependabot", Component: DashboardSidebarItem }),
    client.addCommandCenterItem({
      id: "open-alerts",
      title: "Dependabot: アラート一覧を開く",
      icon: dependabotIcon,
      keywords: ["dependabot", "alert", "security", "脆弱性", "アラート"],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: SCREEN_ID });
      },
    }),
    client.addSettingsScreen({ id: "settings", title: "設定", icon: "Settings", Component: SettingsScreen }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
