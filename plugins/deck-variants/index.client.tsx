import type { PluginClientContext, PluginWorkspaceCommandContext } from "@getpaseo/plugin/client";
import { PANEL_ID } from "./client/nav";
import { panelParams, VariantsPanel } from "./client/VariantsPanel";
import { locateRpc } from "./shared/variants";

const FILE_PANELS = ["paseo/file", "marp-viewer/preview"];

/** フォーカス中のタブが表しているファイルの差分を、横に開く。 */
async function openFocused({ workspace, workspaceLayout, rpc }: PluginWorkspaceCommandContext) {
  const { tabs, focusedTabId } = workspaceLayout.get();
  const tab = tabs.find((t) => t.id === focusedTabId);
  const file = tab && FILE_PANELS.includes(tab.panelId) ? tab.params.path : undefined;
  let params: { path?: string } = {};
  if (typeof file === "string") {
    const found = await rpc(locateRpc, { workspaceId: workspace.id, path: file });
    params = { path: found.ok ? found.path : file };
  }
  workspaceLayout.open({ panelId: PANEL_ID, params }, { placement: { type: "beside" } });
}

export default function contribute(client: PluginClientContext) {
  const keywords = ["variant", "diff", "marp", "override", "オーバーライド", "差分"];
  const removers = [
    client.addWorkspacePanel({
      id: PANEL_ID,
      title: "バリアント",
      icon: "GitCompare",
      locations: ["workspace", "explorer"],
      params: panelParams,
      identity: (params) => params.path ?? "",
      Component: VariantsPanel,
    }),
    client.addCommandCenterItem({
      id: "open-variants",
      title: "バリアント: 一覧を開く",
      icon: "GitCompare",
      keywords,
      context: "workspace",
      onSelect({ workspaceLayout }) {
        workspaceLayout.open({ panelId: PANEL_ID, params: {} });
      },
    }),
    client.addCommandCenterItem({
      id: "open-focused-variant",
      title: "バリアント: 開いているファイルの差分",
      icon: "GitCompare",
      keywords,
      context: "workspace",
      onSelect: openFocused,
    }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
