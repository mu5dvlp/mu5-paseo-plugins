import { useRpc, useTabState, type PluginTab } from "@getpaseo/plugin/client";
import { copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { z } from "zod";
import { diffRpc, splitRpc, type DiffMode, type VariantNode } from "../shared/variants";
import { Chip, Message, MONO, SmallButton, stateBadge, type Theme } from "./common";
import { DiffView } from "./DiffView";
import type { Nav } from "./nav";
import { SplitView } from "./SplitView";
import { fileName, lineage } from "./tree";

/** これより狭いと左右に並べず、上下の 1 列にする。 */
const SPLIT_MIN_WIDTH = 640;
const viewState = z.object({ view: z.enum(["split", "slides"]) });

function Breadcrumb({ theme, nodes, path, nav }: { theme: Theme; nodes: VariantNode[]; path: string; nav: Nav }) {
  const c = theme.colors;
  const { chain, cycle } = lineage(nodes, path);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
      {cycle ? <Text style={{ color: c.statusDanger, fontSize: 12 }}>× 循環しています …→</Text> : null}
      {chain.map((node, i) => {
        const current = node.path === path;
        const label = `${fileName(node.path)}${node.kind === "origin" ? "（本家）" : ""}`;
        return (
          <View key={node.path} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {i > 0 ? <Text style={{ color: c.foregroundMuted }}>→</Text> : null}
            <Pressable
              onPress={() => nav.panel(node.path)}
              disabled={current}
              accessibilityRole="link"
              accessibilityLabel={label}
              accessibilityState={{ selected: current }}
            >
              <Text
                style={{
                  color: current ? c.foreground : c.foregroundMuted,
                  fontWeight: current ? "700" : "400",
                  textDecorationLine: current ? "none" : "underline",
                }}
              >
                {label}
              </Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

function SyncHint({ theme, command }: { theme: Theme; command: string | null }) {
  const c = theme.colors;
  const toast = useToast();
  const muted = { color: c.foregroundMuted, fontSize: 12 };
  if (!command) return <Text style={muted}>取り込みは、このリポジトリのバリアント管理ツールで行ってください</Text>;
  const copy = () =>
    copyText(command).then(
      () => toast.show("コピーしました", { variant: "success" }),
      () => toast.error("コピーできませんでした。選択してコピーしてください"),
    );
  return (
    <View style={{ gap: 4, alignItems: "flex-start" }}>
      <Text style={muted}>取り込むコマンド</Text>
      <Text selectable style={[MONO, { color: c.foreground, fontSize: theme.fontSize?.code ?? 12 }]}>
        {command}
      </Text>
      <SmallButton theme={theme} label="コピー" onPress={() => void copy()} />
    </View>
  );
}

export function VariantView({
  theme,
  workspaceId,
  compact,
  padding,
  nodes,
  node,
  nav,
  tab,
  onRetry,
}: {
  theme: Theme;
  workspaceId: string;
  compact: boolean;
  padding: number;
  nodes: VariantNode[];
  node: VariantNode;
  nav: Nav;
  tab: PluginTab;
  onRetry(): void;
}) {
  const c = theme.colors;
  const diffVariant = useRpc(diffRpc);
  const splitVariant = useRpc(splitRpc);
  const [{ view }, setView] = useTabState(tab, viewState, { view: "split" });
  const [wanted, setWanted] = useState<DiffMode>("overrides");
  // 分割ペインもあるので、画面ではなくパネルの実際の幅で決める
  const [width, setWidth] = useState(0);
  const unified = width ? width < SPLIT_MIN_WIDTH : compact;
  const mode: DiffMode = node.state === "behind" ? wanted : "overrides";
  const request = { workspaceId, path: node.path, mode };
  const split = useQuery({
    queryKey: ["deck-variants", workspaceId, "split", node.path, mode],
    queryFn: () => splitVariant(request),
    enabled: view === "split",
  });
  const diff = useQuery({
    queryKey: ["deck-variants", workspaceId, "diff", node.path, mode],
    queryFn: () => diffVariant(request),
    enabled: view === "slides",
  });
  const base = nodes.find((n) => n.path === node.base);
  const badge = node.state ? stateBadge(theme, node.state) : null;

  const header = (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <SmallButton theme={theme} label="← 一覧" onPress={() => nav.panel()} />
        {base?.exists ? <SmallButton theme={theme} label="本家を開く" onPress={() => nav.file(base.path)} /> : null}
        <SmallButton theme={theme} label="このファイルを開く" onPress={() => nav.file(node.path)} />
      </View>
      <Breadcrumb theme={theme} nodes={nodes} path={node.path} nav={nav} />
      <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{node.path}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        {badge ? <Text style={{ color: badge.color, fontSize: 12, fontWeight: "600" }}>{badge.label}</Text> : null}
        {node.cycle ? <Text style={{ color: c.statusDanger, fontSize: 12 }}>× 本家の指定が循環しています</Text> : null}
        {node.counts ? (
          <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
            オーバーライド: 変更 {node.counts.changed}・追加 {node.counts.added}・削除 {node.counts.removed}
          </Text>
        ) : null}
      </View>
      {node.state === "base-missing" ? <Text style={{ color: c.statusDanger }}>本家 {node.base} が見つかりません。</Text> : null}
      {node.state === "behind" ? (
        <View style={{ gap: 6 }}>
          <Text style={{ color: c.statusWarning }}>本家に未取り込みの変更があります。</Text>
          <View style={{ flexDirection: "row", gap: 6 }}>
            <Chip theme={theme} label="オーバーライド" selected={mode === "overrides"} onPress={() => setWanted("overrides")} />
            <Chip theme={theme} label="未取り込み" selected={mode === "pending"} onPress={() => setWanted("pending")} />
          </View>
          <SyncHint theme={theme} command={node.syncCommand} />
        </View>
      ) : null}
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Chip
          theme={theme}
          label={unified ? "上下比較" : "左右比較"}
          selected={view === "split"}
          onPress={() => setView({ view: "split" })}
        />
        <Chip theme={theme} label="スライド別" selected={view === "slides"} onPress={() => setView({ view: "slides" })} />
      </View>
    </View>
  );

  const query = view === "split" ? split : diff;
  const failure = query.data && !query.data.ok ? query.data.error : query.error?.message;
  const status = query.isPending ? (
    <ActivityIndicator color={c.foregroundMuted} />
  ) : failure ? (
    <Message theme={theme} title="差分を表示できません" body={failure} onRetry={onRetry} />
  ) : null;

  // 表示モードが変わったら開閉状態を捨てる
  return (
    <View style={{ flex: 1 }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {view === "split" ? (
        <SplitView
          key={mode}
          theme={theme}
          workspaceId={workspaceId}
          split={split.data?.ok && !failure ? split.data : null}
          unified={unified}
          header={header}
          status={status}
          padding={padding}
        />
      ) : (
        <DiffView
          key={mode}
          theme={theme}
          workspaceId={workspaceId}
          diff={diff.data?.ok && !failure ? diff.data : null}
          header={header}
          status={status}
          padding={padding}
        />
      )}
    </View>
  );
}
