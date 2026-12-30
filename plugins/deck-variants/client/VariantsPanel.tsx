import { useRpc, useSubscription, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { z } from "zod";
import { listRpc, watchSubscription } from "../shared/variants";
import { Message, SmallButton } from "./common";
import { FileList } from "./FileList";
import { useNav } from "./nav";
import { OriginView } from "./OriginView";
import { fileName } from "./tree";
import { VariantView } from "./VariantView";

export const panelParams = z.object({ path: z.string().optional() });

export function VariantsPanel({ workspaceId, theme, layout, params, tab }: PluginWorkspacePanelProps<z.infer<typeof panelParams>>) {
  const c = theme.colors;
  const padding = layout.compact ? 12 : 20;
  const listVariants = useRpc(listRpc);
  const queryClient = useQueryClient();
  const nav = useNav(workspaceId);
  const { path } = params;
  const { setTitle } = tab;
  useEffect(() => setTitle(path ? fileName(path) : null), [path, setTitle]);

  const refresh = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: ["deck-variants", workspaceId] }),
    [queryClient, workspaceId],
  );
  const watch = useSubscription(watchSubscription, { workspaceId }, refresh);
  // 監視が始まる前の変更を取りこぼさないように、開始時にも読み直す
  useEffect(() => {
    if (watch.status === "live") refresh();
  }, [watch.status, refresh]);

  const list = useQuery({
    queryKey: ["deck-variants", workspaceId, "list"],
    queryFn: () => listVariants({ workspaceId }),
  });

  const body = () => {
    if (!list.data?.ok) {
      const error = list.data && !list.data.ok ? list.data.error : list.error?.message;
      return (
        <View style={{ padding }}>
          {error ? (
            <Message theme={theme} title="読み込めませんでした" body={error} onRetry={refresh} />
          ) : (
            <ActivityIndicator color={c.foregroundMuted} />
          )}
        </View>
      );
    }
    const { nodes, truncated } = list.data;
    if (!path) {
      return (
        <FileList
          theme={theme}
          compact={layout.compact}
          padding={padding}
          nodes={nodes}
          truncated={truncated}
          nav={nav}
          onRetry={refresh}
        />
      );
    }
    const node = nodes.find((n) => n.path === path);
    if (!node) {
      return (
        <View style={{ padding, gap: 8, alignItems: "flex-start" }}>
          <Message theme={theme} title="このファイルはバリアントでも本家でもありません" body={path} />
          <SmallButton theme={theme} label="一覧を開く" onPress={() => nav.panel()} />
        </View>
      );
    }
    return node.kind === "origin" ? (
      <OriginView theme={theme} compact={layout.compact} padding={padding} nodes={nodes} node={node} nav={nav} />
    ) : (
      <VariantView
        key={node.path}
        theme={theme}
        workspaceId={workspaceId}
        compact={layout.compact}
        padding={padding}
        nodes={nodes}
        node={node}
        nav={nav}
        tab={tab}
        onRetry={refresh}
      />
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.surface0 }}>
      {watch.status === "error" ? (
        <Text style={{ color: c.statusWarning, fontSize: 12, paddingHorizontal: padding, paddingTop: 8 }}>
          自動更新が止まっています: {watch.error.message}
        </Text>
      ) : null}
      {body()}
    </View>
  );
}
