import { useWorkspace, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useMemo, useState } from "react";
import { ContainerList } from "./ContainerList";
import { Toolbar } from "./Toolbar";
import { useOverview } from "./useDocker";

export const PANEL_ID = "docker";

/** ワークスペースのフォルダに対応する compose プロジェクトを先頭に出す。 */
export function WorkspacePanel({ workspaceId, theme, layout }: PluginWorkspacePanelProps) {
  // projectRootPath (リポジトリのルート) と directory (worktree など) の両方で照合する。
  const paths = useWorkspace(workspaceId, (w) => [w.projectRootPath, w.directory].filter(Boolean).join("\n"));
  const dirs = useMemo(() => (paths ? paths.split("\n") : []), [paths]);
  const [query, setQuery] = useState("");
  const overview = useOverview();

  const toolbar = (
    <Toolbar
      theme={theme}
      compact={layout.compact}
      heading="Docker"
      query={query}
      onQuery={setQuery}
      placeholder="プロジェクト・サービス・イメージ・ポートで検索"
      refreshing={overview.isFetching}
      onRefresh={() => void overview.refetch()}
    />
  );
  return <ContainerList theme={theme} compact={layout.compact} overview={overview} query={query} toolbar={toolbar} workspaceDirs={dirs} />;
}
