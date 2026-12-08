import type { PluginClientContext } from "@getpaseo/plugin/client";
import { githubIcon } from "./client/icons";
import { AccountSidebarItem, AccountsScreen, SCREEN_ID, SettingsScreen } from "./client/screens";

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addScreen({ id: SCREEN_ID, title: "GitHub アカウント", Component: AccountsScreen }),
    client.addSidebarFooterItem({ id: "gh-account", title: "GitHub アカウント (gh)", Component: AccountSidebarItem }),
    client.addCommandCenterItem({
      id: "switch-account",
      title: "GitHub: gh のアカウントを切り替え",
      icon: githubIcon,
      keywords: ["gh", "github", "auth", "switch", "account", "アカウント"],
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
