import { FlatList } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { Pressable, Text, View, type FlatList as NativeFlatList } from "react-native";
import type { SplitResult } from "../shared/variants";
import { useSlideActions } from "./actions";
import { SmallButton, type Theme } from "./common";
import { useNav } from "./nav";
import { buildItems, changeStarts, type Item } from "./splitItems";
import { SlideHeader, SplitLine, UnifiedRow } from "./SplitLines";

export type Split = Extract<SplitResult, { ok: true }>;

export function SplitView({
  theme,
  workspaceId,
  split,
  unified,
  header,
  status,
  padding,
}: {
  theme: Theme;
  workspaceId: string;
  split: Split | null;
  unified: boolean;
  header: ReactElement;
  status: ReactElement | null;
  padding: number;
}) {
  const c = theme.colors;
  const actionsFor = useSlideActions(workspaceId, split);
  const nav = useNav(workspaceId);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [current, setCurrent] = useState(-1);
  const list = useRef<NativeFlatList<Item>>(null);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (retry.current && clearTimeout(retry.current)), []);

  const items = useMemo(() => (split ? buildItems(split.rows, { expanded, showAll, unified }) : []), [split, expanded, showAll, unified]);
  const starts = useMemo(() => changeStarts(items), [items]);
  const position = Math.min(current, starts.length - 1);

  const go = (step: number) => {
    if (!starts.length) return;
    const next = position < 0 ? (step > 0 ? 0 : starts.length - 1) : (position + step + starts.length) % starts.length;
    setCurrent(next);
    list.current?.scrollToIndex({ index: starts[next], viewPosition: 0.2 });
  };

  const pending = split?.mode === "pending";
  // 取り込み済みの版は控えなので、押したときに開くのは今の本家
  const labels = split
    ? [
        { sign: "− ", path: split.base, version: "取り込み済みの版", exists: split.state !== "base-missing" },
        { sign: "+ ", path: pending ? split.base : split.path, version: pending ? "現在の版" : "バリアント", exists: true },
      ]
    : null;
  // 見出しの行が画面の上端に達したら、同じものを一覧の上に重ねて固定する
  const [pinned, setPinned] = useState(false);
  const scrollY = useRef(0);
  const labelsY = useRef(Infinity);
  const updatePinned = () => setPinned(scrollY.current >= labelsY.current);

  const labelBar = labels ? (
    <View
      style={{
        flexDirection: unified ? "column" : "row",
        paddingVertical: 6,
        backgroundColor: c.surface0,
        borderBottomWidth: 1,
        borderColor: c.border,
      }}
    >
      {labels.map(({ sign, path, version, exists }) => (
        <View key={sign} style={{ ...(unified ? null : { flex: 1 }), minWidth: 0, flexDirection: "row", paddingHorizontal: 8 }}>
          <Pressable
            disabled={!exists}
            onPress={() => nav.file(path)}
            accessibilityRole="link"
            accessibilityLabel={`${path} を開く`}
            hitSlop={6}
            style={{ flexShrink: 1 }}
          >
            <Text style={{ color: c.foreground, fontSize: 12, fontWeight: "600" }}>
              {unified ? sign : ""}
              <Text style={exists ? { textDecorationLine: "underline" } : null}>{path}</Text>（{version}）
            </Text>
          </Pressable>
        </View>
      ))}
    </View>
  ) : null;

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, minHeight: 0 }}>
        <FlatList
          ref={list}
          data={items}
          keyExtractor={(item) => item.key}
          initialNumToRender={40}
          windowSize={11}
          scrollEventThrottle={16}
          onScroll={({ nativeEvent }) => {
            scrollY.current = nativeEvent.contentOffset.y;
            updatePinned();
          }}
          // 行の高さは折り返しで変わるので、未描画の位置へはおおよそ移動してから合わせ直す
          onScrollToIndexFailed={({ index, averageItemLength }) => {
            list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
            if (retry.current) clearTimeout(retry.current);
            retry.current = setTimeout(() => list.current?.scrollToIndex({ index, viewPosition: 0.2, animated: false }), 100);
          }}
          ListHeaderComponent={
            <View>
              <View style={{ gap: 10, padding }}>
                {header}
                {status}
                {split && !starts.length ? <Text style={{ color: c.foregroundMuted }}>違いはありません。</Text> : null}
              </View>
              {labelBar ? (
                <View
                  onLayout={({ nativeEvent }) => {
                    labelsY.current = nativeEvent.layout.y;
                    updatePinned();
                  }}
                >
                  {labelBar}
                </View>
              ) : null}
            </View>
          }
          renderItem={({ item }) => {
            if (item.type === "split") {
              return <SplitLine theme={theme} row={item.row} copyLeft={item.copy?.left} copyRight={item.copy?.right} />;
            }
            if (item.type === "unified") return <UnifiedRow theme={theme} line={item.line} copy={item.copy} />;
            if (item.type === "slide") {
              return <SlideHeader theme={theme} row={item.row} actions={actionsFor(item.row.old, item.row.new)} />;
            }
            return (
              <Pressable
                onPress={() => setExpanded((set) => new Set(set).add(item.id))}
                accessibilityRole="button"
                accessibilityLabel={`変更のない ${item.count} 行を表示`}
                style={{ paddingVertical: 6, alignItems: "center", borderTopWidth: 1, borderColor: c.border }}
              >
                <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>⋯ 変更のない {item.count} 行を表示</Text>
              </Pressable>
            );
          }}
        />
        {pinned && labelBar ? <View style={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 1 }}>{labelBar}</View> : null}
      </View>
      {split ? (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
            padding: 8,
            borderTopWidth: 1,
            borderColor: c.border,
          }}
        >
          <SmallButton theme={theme} label="↑ 前の変更" onPress={() => go(-1)} />
          <Text style={{ color: c.foreground, fontSize: 12, fontVariant: ["tabular-nums"] }}>
            {position < 0 ? "–" : position + 1} / {starts.length}
          </Text>
          <SmallButton theme={theme} label="↓ 次の変更" onPress={() => go(1)} />
          <SmallButton
            theme={theme}
            label={showAll ? "変更の周辺だけ表示" : "全文を表示"}
            onPress={() => {
              setShowAll(!showAll);
              setExpanded(new Set());
              setCurrent(-1);
            }}
          />
        </View>
      ) : null}
    </View>
  );
}
