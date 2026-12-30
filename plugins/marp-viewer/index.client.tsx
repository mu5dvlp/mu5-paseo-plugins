import type { PluginClientContext } from "@getpaseo/plugin/client";
import { z } from "zod";
import { Panel } from "./client/Panel";
import { PANEL_ID } from "./client/panelId";

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addWorkspacePanel({
      id: PANEL_ID,
      title: "Marp",
      icon: "Presentation",
      locations: ["workspace", "explorer"],
      params: z.object({ path: z.string().optional(), slide: z.number().optional() }),
      identity: (params) => params.path ?? "",
      Component: Panel,
    }),
    client.addCommandCenterItem({
      id: "open-picker",
      title: "Marp: デッキを開く",
      icon: "Presentation",
      keywords: ["marp", "slide", "deck", "スライド"],
      context: "workspace",
      onSelect({ workspaceLayout }) {
        workspaceLayout.open({ panelId: PANEL_ID });
      },
    }),
    client.addCommandCenterItem({
      id: "preview-current",
      title: "Marp: 開いているファイルをプレビュー",
      icon: "Presentation",
      keywords: ["marp", "preview", "slide", "プレビュー"],
      context: "workspace",
      onSelect({ workspace, workspaceLayout }) {
        const { tabs, focusedTabId } = workspaceLayout.get();
        const focused = tabs.find((tab) => tab.id === focusedTabId);
        let path = focused?.panelId === "paseo/file" ? focused.params.path : undefined;
        if (typeof path !== "string" || !/\.(md|markdown)$/i.test(path)) {
          workspaceLayout.open({ panelId: PANEL_ID });
          return;
        }
        // 同じデッキのタブが 2 つできないよう、ワークスペース内の絶対パスは相対にする
        const prefix = `${workspace.directory}/`;
        if (path.startsWith(prefix)) path = path.slice(prefix.length);
        workspaceLayout.open({ panelId: PANEL_ID, params: { path } }, { placement: { type: "beside" } });
      },
    }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
