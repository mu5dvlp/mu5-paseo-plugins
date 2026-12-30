import { Pressable, Text, View } from "react-native";
import { stateBadge, type Theme } from "./common";
import { fileName, folderOf, type TreeRow } from "./tree";

export function NodeRow({
  theme,
  row,
  compact,
  variantCount,
  onPress,
}: {
  theme: Theme;
  row: TreeRow;
  compact: boolean;
  /** 本家の行に出すバリアント数。 */
  variantCount?: number;
  onPress(): void;
}) {
  const c = theme.colors;
  const { node, depth } = row;
  const folder = folderOf(node.path);
  const badge = node.state ? stateBadge(theme, node.state) : null;
  const muted = { color: c.foregroundMuted, fontSize: 12 };
  const danger = { color: c.statusDanger, fontSize: 12 };
  const origin = node.kind === "origin" ? `本家・バリアント ${variantCount ?? 0}` : null;
  const counts = node.counts ? `変更 ${node.counts.changed}・追加 ${node.counts.added}・削除 ${node.counts.removed}` : null;
  const details = [origin, !node.exists && "見つかりません", node.cycle && "循環しています", badge?.label, counts];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[node.path, ...details.filter(Boolean)].join(" ")}
      style={{
        marginLeft: Math.min(depth, 6) * (compact ? 12 : 20),
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: 8,
        backgroundColor: node.kind === "origin" ? c.surface1 : "transparent",
        padding: 10,
        gap: 4,
      }}
    >
      <Text style={{ color: c.foreground, fontSize: theme.fontSize?.base ?? 14, fontWeight: "600" }}>
        {depth > 0 ? "└ " : ""}
        {fileName(node.path)}
      </Text>
      {folder ? <Text style={muted}>{folder}/</Text> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {origin ? <Text style={muted}>{origin}</Text> : null}
        {!node.exists ? <Text style={danger}>× 見つかりません</Text> : null}
        {node.cycle ? <Text style={danger}>× 循環しています</Text> : null}
        {badge ? <Text style={{ color: badge.color, fontSize: 12, fontWeight: "600" }}>{badge.label}</Text> : null}
        {counts ? <Text style={muted}>{counts}</Text> : null}
      </View>
    </Pressable>
  );
}
