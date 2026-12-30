import { useWorkspaceLayout } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";

export const PANEL_ID = "variants";

export function useNav(workspaceId: string) {
  const layout = useWorkspaceLayout(workspaceId);
  const toast = useToast();
  const open = (panelId: string, params: Record<string, string>) => {
    try {
      layout.open({ panelId, params });
    } catch {
      toast.error("開けませんでした");
    }
  };
  return {
    /** path を省くと一覧。 */
    panel: (path?: string) => open(PANEL_ID, path ? { path } : {}),
    file: (path: string) => open("paseo/file", { path }),
  };
}

export type Nav = ReturnType<typeof useNav>;
