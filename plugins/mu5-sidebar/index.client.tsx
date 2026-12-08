import type { PluginClientContext } from "@getpaseo/plugin/client";
import { DividedWorkspaces } from "./client/divided-workspaces";

export default function contribute(client: PluginClientContext) {
  return client.addSidebarView({
    id: "divided-workspaces",
    title: "mu5 Sidebar",
    description: "Projects with icons, indented workspaces, drag reorder, and workspace actions",
    Component: DividedWorkspaces,
  });
}
