// 左右比較と上下比較の 1 行分。
import { copyText, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { memo, useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Segment } from "../shared/variants";
import { HIGHLIGHT, MONO, type Theme } from "./common";
import type { EntryAction } from "./EntryRow";
import type { LineRow, SlideRow, UnifiedLine } from "./splitItems";

const NUMBER_WIDTH = 38;

type Tone = "add" | "del" | null;

/** テーマ色の形式に依存しないよう、透過は重ねた View の opacity で作る。 */
function Tint({ theme, tone }: { theme: Theme; tone: Tone }) {
  if (!tone) return null;
  const color = tone === "add" ? theme.colors.statusSuccess : theme.colors.statusDanger;
  return <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: color, opacity: 0.14 }} />;
}

function textStyle(theme: Theme, muted: boolean) {
  return [MONO, { fontSize: theme.fontSize?.code ?? 12, color: muted ? theme.colors.foregroundMuted : theme.colors.foreground }];
}

function Body({
  theme,
  muted,
  text,
  segments,
  copyable,
}: {
  theme: Theme;
  muted: boolean;
  text: string;
  segments?: Segment[];
  copyable: boolean;
}) {
  return (
    <Text selectable style={[...textStyle(theme, muted), { flex: 1, minWidth: 0, paddingRight: copyable ? COPY_PADDING : 0 }]}>
      {segments
        ? segments.map((s, i) => (
            <Text key={i} style={[MONO, s.hl ? HIGHLIGHT : null]}>
              {s.text}
            </Text>
          ))
        : text || " "}
    </Text>
  );
}

function LineNumber({ theme, n }: { theme: Theme; n: number | undefined }) {
  return <Text style={[...textStyle(theme, true), { width: NUMBER_WIDTH, textAlign: "right", paddingRight: 6 }]}>{n ?? ""}</Text>;
}

const SIGN = { add: "+", del: "−" } as const;

/** 行番号と +/− の列。本文との境目がわかるように背景を変える。変更行は本文と同じ色を重ねて濃くする。 */
function Gutter({ theme, tone, numbers }: { theme: Theme; tone: Tone; numbers: (number | undefined)[] }) {
  return (
    <View
      style={{
        flexDirection: "row",
        marginRight: 6,
        backgroundColor: tone ? "transparent" : theme.colors.surface1,
        borderRightWidth: 1,
        borderColor: theme.colors.border,
      }}
    >
      <Tint theme={theme} tone={tone} />
      {numbers.map((n, i) => (
        <LineNumber key={i} theme={theme} n={n} />
      ))}
      <Text style={[...textStyle(theme, !tone), { width: 14 }]}>{tone ? SIGN[tone] : " "}</Text>
    </View>
  );
}

// コピーボタンがある行は、ボタンが収まる高さと、本文が下に潜らない右の余白を取る。
// 余白をセル側に付けると左右の幅の比が変わり、中央の境界がずれるので、本文に付ける
const COPY_ROW_HEIGHT = 24;
const COPY_PADDING = 24;
const COPIED_MS = 1500;
const COPY_LABEL = { left: "削除された行をコピー", right: "追加された行をコピー" } as const;

/** 変更のかたまりの右上に置く、片側の行だけをコピーするボタン。 */
function CopyButton({ theme, side, text }: { theme: Theme; side: "left" | "right"; text: string }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const copy = () =>
    copyText(text).then(
      () => {
        setCopied(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), COPIED_MS);
      },
      () => toast.error("コピーできませんでした"),
    );
  return (
    <Pressable
      onPress={() => void copy()}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={COPY_LABEL[side]}
      style={{
        position: "absolute",
        top: 2,
        right: 4,
        width: 20,
        height: 20,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 4,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface0,
      }}
    >
      <Icon name={copied ? "Check" : "Copy"} size={12} color={theme.colors.foreground} />
    </Pressable>
  );
}

export const SplitLine = memo(function SplitLine({
  theme,
  row,
  copyLeft,
  copyRight,
}: {
  theme: Theme;
  row: LineRow;
  copyLeft?: string;
  copyRight?: string;
}) {
  const cell = (side: "left" | "right") => {
    const line = row[side];
    const changed = row.change === "changed";
    const tone: Tone = changed && line ? (side === "left" ? "del" : "add") : null;
    const copy = side === "left" ? copyLeft : copyRight;
    return (
      <View
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          paddingRight: 4,
          // 対応する行がない側は塗り分けた空欄
          backgroundColor: line ? "transparent" : theme.colors.surface1,
          borderLeftWidth: side === "right" ? 1 : 0,
          borderColor: theme.colors.border,
        }}
      >
        <Tint theme={theme} tone={tone} />
        {line ? (
          <>
            <Gutter theme={theme} tone={tone} numbers={[line.n]} />
            {/* 同じ行の本文は右側だけが持っている */}
            <Body theme={theme} muted={!changed} text={line.text ?? row.right!.text!} segments={line.segments} copyable={copy !== undefined} />
          </>
        ) : null}
        {copy === undefined ? null : <CopyButton theme={theme} side={side} text={copy} />}
      </View>
    );
  };
  const minHeight = copyLeft === undefined && copyRight === undefined ? undefined : COPY_ROW_HEIGHT;
  return (
    <View style={{ flexDirection: "row", alignItems: "stretch", minHeight }}>
      {cell("left")}
      {cell("right")}
    </View>
  );
});

export const UnifiedRow = memo(function UnifiedRow({ theme, line, copy }: { theme: Theme; line: UnifiedLine; copy?: string }) {
  const tone: Tone = line.sign === "add" || line.sign === "del" ? line.sign : null;
  return (
    <View
      style={{
        flexDirection: "row",
        paddingRight: 4,
        minHeight: copy === undefined ? undefined : COPY_ROW_HEIGHT,
      }}
    >
      <Tint theme={theme} tone={tone} />
      <Gutter theme={theme} tone={tone} numbers={[line.old, line.new]} />
      <Body theme={theme} muted={!tone} text={line.text} segments={line.segments} copyable={copy !== undefined} />
      {copy === undefined ? null : <CopyButton theme={theme} side={line.sign === "del" ? "left" : "right"} text={copy} />}
    </View>
  );
});

const CHANGE_LABEL = { equal: "", changed: "変更", added: "追加", removed: "削除" } as const;

export function SlideHeader({
  theme,
  row,
  actions,
}: {
  theme: Theme;
  row: SlideRow;
  actions: EntryAction[];
}) {
  const c = theme.colors;
  const describe = (slide: SlideRow["old"]) =>
    !slide ? "—" : slide.page === 0 ? "front-matter" : `p.${slide.page}「${slide.heading || "(見出しなし)"}」`;
  const label = CHANGE_LABEL[row.change];
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 8,
        paddingVertical: 2,
        backgroundColor: c.surface1,
        borderTopWidth: 1,
        borderColor: c.border,
      }}
    >
      {label ? <Text style={{ color: c.foreground, fontSize: 11, fontWeight: "700" }}>{label}</Text> : null}
      {(["left", "right"] as const).map((side) => {
        const slide = side === "left" ? row.old : row.new;
        return (
          <Text key={side} numberOfLines={1} style={{ color: c.foregroundMuted, fontSize: 11, flexShrink: 1 }}>
            {side === "right" ? "→ " : ""}
            {describe(slide)}
          </Text>
        );
      })}
      {actions.map((a) => (
        <Pressable key={a.label} onPress={a.onPress} accessibilityRole="button" accessibilityLabel={a.label}>
          <Text style={{ color: c.foreground, fontSize: 11, textDecorationLine: "underline" }}>{a.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
