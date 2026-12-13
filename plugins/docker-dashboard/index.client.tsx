import type { PluginClientContext } from "@getpaseo/plugin/client";
import { DockerScreen, SCREEN_ID } from "./client/DockerScreen";
import { dockerIcon } from "./client/icons";
import { DockerSidebarItem } from "./client/SidebarItem";
import { SettingsScreen } from "./client/SettingsScreen";
import { PANEL_ID, WorkspacePanel } from "./client/WorkspacePanel";

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addScreen({ id: SCREEN_ID, title: "Docker", Component: DockerScreen }),
    client.addWorkspacePanel({
      id: PANEL_ID,
      title: "Docker",
      icon: dockerIcon,
      locations: ["workspace", "explorer"],
      Component: WorkspacePanel,
    }),
    client.addSidebarHeaderItem({ id: "docker", title: "Docker", Component: DockerSidebarItem }),
    client.addCommandCenterItem({
      id: "open-dashboard",
      title: "Docker: ダッシュボードを開く",
      icon: dockerIcon,
      keywords: ["docker", "compose", "container", "コンテナ"],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: SCREEN_ID });
      },
    }),
    client.addCommandCenterItem({
      id: "open-workspace-containers",
      title: "Docker: このワークスペースのコンテナ",
      icon: dockerIcon,
      keywords: ["docker", "compose", "container", "コンテナ", "ワークスペース"],
      context: "workspace",
      onSelect({ workspaceLayout }) {
        workspaceLayout.open({ panelId: PANEL_ID });
      },
    }),
    client.addSettingsScreen({ id: "settings", title: "設定", icon: "Settings", Component: SettingsScreen }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
