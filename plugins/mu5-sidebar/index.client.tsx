import type { PluginClientContext } from "@getpaseo/plugin/client";
import { DividedWorkspaces } from "./client/divided-workspaces";
import { SettingsScreen } from "./client/settings-screen";

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addSidebarView({
      id: "divided-workspaces",
      title: "mu5 Sidebar",
      description: "Projects with icons, indented workspaces, drag reorder, and workspace actions",
      Component: DividedWorkspaces,
    }),
    client.addSettingsScreen({ id: "settings", title: "設定", icon: "Settings", Component: SettingsScreen }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
