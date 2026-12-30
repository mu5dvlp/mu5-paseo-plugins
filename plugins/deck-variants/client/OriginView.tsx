import { ScrollView } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import type { VariantNode } from "../shared/variants";
import { SmallButton, type Theme } from "./common";
import type { Nav } from "./nav";
import { NodeRow } from "./NodeRow";
import { descendants, fileName } from "./tree";

export function OriginView({
  theme,
  compact,
  padding,
  nodes,
  node,
  nav,
}: {
  theme: Theme;
  compact: boolean;
  padding: number;
  nodes: VariantNode[];
  node: VariantNode;
  nav: Nav;
}) {
  const c = theme.colors;
  const rows = descendants(nodes, node.path);
  return (
    <ScrollView contentContainerStyle={{ padding, gap: 8 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <SmallButton theme={theme} label="← 一覧" onPress={() => nav.panel()} />
        {node.exists ? <SmallButton theme={theme} label="本家を開く" onPress={() => nav.file(node.path)} /> : null}
      </View>
      <Text style={{ color: c.foreground, fontSize: theme.fontSize?.lg ?? 16, fontWeight: "600" }}>
        {fileName(node.path)}（本家）
      </Text>
      <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{node.path}</Text>
      {!node.exists ? <Text style={{ color: c.statusDanger }}>× このファイルは見つかりません。</Text> : null}
      <Text style={{ color: c.foregroundMuted }}>このファイルのバリアント: {rows.length}</Text>
      {rows.map((row) => (
        <NodeRow key={row.node.path} theme={theme} row={row} compact={compact} onPress={() => nav.panel(row.node.path)} />
      ))}
    </ScrollView>
  );
}
