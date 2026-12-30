import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useEffect } from "react";
import { DeckPicker } from "./DeckPicker";
import { DeckViewer, type PanelParams } from "./DeckViewer";

export function Panel(props: PluginWorkspacePanelProps<PanelParams>) {
  const { path } = props.params;
  const { setTitle } = props.tab;
  useEffect(() => {
    setTitle(path ? path.slice(path.lastIndexOf("/") + 1) : null);
  }, [path, setTitle]);
  return path ? <DeckViewer key={`${props.workspaceId}\n${path}`} {...props} path={path} /> : <DeckPicker {...props} />;
}
