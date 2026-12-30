import { useRpc, useWorkspaceLayout, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { FlatList, Loading } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { Pressable, Text, View } from "react-native";
import { decksList } from "../shared/rpc";
import { IconButton, Message } from "./common";
import { PANEL_ID } from "./panelId";

export function DeckPicker({ theme, workspaceId }: PluginWorkspacePanelProps<object>) {
  const c = theme.colors;
  const list = useRpc(decksList);
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const query = useQuery({ queryKey: ["marp-viewer", "decks", workspaceId], queryFn: () => list({ workspaceId }) });
  const data = query.data;
  const problem = data && !data.ok ? data.error : query.error ? `読み込めませんでした: ${query.error.message}` : null;

  return (
    <View style={{ flex: 1, backgroundColor: c.surface0 }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: c.border }}>
        <Text style={{ flex: 1, color: c.foreground, fontSize: 13, fontWeight: "600" }}>Marp デッキ</Text>
        <IconButton theme={theme} icon="RefreshCw" label="更新" disabled={query.isFetching} onPress={() => void query.refetch()} />
      </View>
      {problem ? <Message theme={theme} text={problem} /> : null}
      {query.isLoading ? <Loading /> : null}
      {data?.ok ? (
        <FlatList
          data={data.decks}
          keyExtractor={(deck) => deck.path}
          ListEmptyComponent={<Message theme={theme} text="front matter に marp: true がある Markdown が見つかりません。" />}
          ListFooterComponent={data.truncated ? <Message theme={theme} text="数が多いため、一部だけを表示しています。" /> : null}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => workspaceLayout.open({ panelId: PANEL_ID, params: { path: item.path } })}
              accessibilityRole="button"
              accessibilityLabel={`${item.path} を開く`}
              style={{ paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: c.border }}
            >
              <Text numberOfLines={1} style={{ color: c.foreground, fontSize: 14 }}>
                {item.title || item.path}
              </Text>
              <Text numberOfLines={1} style={{ color: c.foregroundMuted, fontSize: 12 }}>
                {`${item.path} · ${new Date(item.mtime).toLocaleString("ja-JP")}`}
              </Text>
            </Pressable>
          )}
        />
      ) : null}
    </View>
  );
}
