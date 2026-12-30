import { FlatList, TextInput } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import type { VariantNode } from "../shared/variants";
import { Message, type Theme } from "./common";
import type { Nav } from "./nav";
import { NodeRow } from "./NodeRow";
import { buildTree, descendants, filterRows } from "./tree";

const SEARCH_FROM = 8;

export function FileList({
  theme,
  compact,
  padding,
  nodes,
  truncated,
  nav,
  onRetry,
}: {
  theme: Theme;
  compact: boolean;
  padding: number;
  nodes: VariantNode[];
  truncated: boolean;
  nav: Nav;
  onRetry(): void;
}) {
  const c = theme.colors;
  const [query, setQuery] = useState("");
  const rows = useMemo(() => buildTree(nodes), [nodes]);
  const shown = useMemo(() => filterRows(rows, query), [rows, query]);

  if (!nodes.length) {
    return (
      <View style={{ padding }}>
        <Message
          theme={theme}
          title="バリアントはありません"
          body="front-matter に「variant-of: <本家>@<sha>」行がある *.md がバリアント（本家を追従しつつ一部を上書きするデッキ）です。ワークスペース内を 6 階層まで探しています。"
          onRetry={onRetry}
        />
      </View>
    );
  }
  return (
    <FlatList
      data={shown}
      keyExtractor={(row) => row.node.path}
      contentContainerStyle={{ padding, gap: 8 }}
      ListHeaderComponent={
        <View style={{ gap: 8 }}>
          <Text style={{ color: c.foreground, fontSize: theme.fontSize?.lg ?? 16, fontWeight: "600" }}>バリアント一覧</Text>
          {truncated ? (
            <Text style={{ color: c.statusWarning, fontSize: 12 }}>ファイルが多いため、一部しか探せていません。</Text>
          ) : null}
          {rows.length > SEARCH_FROM ? (
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="ファイル名・フォルダで検索"
              placeholderTextColor={c.foregroundMuted}
              accessibilityLabel="ファイル名・フォルダで検索"
              style={{ borderWidth: 1, borderColor: c.border, borderRadius: 6, padding: 8, color: c.foreground }}
            />
          ) : null}
          {!shown.length ? <Text style={{ color: c.foregroundMuted }}>一致するファイルはありません。</Text> : null}
        </View>
      }
      renderItem={({ item }) => (
        <NodeRow
          theme={theme}
          row={item}
          compact={compact}
          variantCount={item.node.kind === "origin" ? descendants(nodes, item.node.path).length : undefined}
          onPress={() => nav.panel(item.node.path)}
        />
      )}
    />
  );
}
