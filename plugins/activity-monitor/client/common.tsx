import type { PluginHostProps } from "@getpaseo/plugin/client";
import type { ReactNode } from "react";
import { Pressable, Text, View, type TextStyle } from "react-native";

export type Theme = PluginHostProps["theme"];

export const TABULAR: TextStyle = { fontVariant: ["tabular-nums"] };

export function Empty({ theme, text }: { theme: Theme; text: string }) {
  return <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13, paddingVertical: 6 }}>{text}</Text>;
}

/** 状態を色と文字の両方で示す小さなチップ。 */
export function Chip({ theme, label, tone }: { theme: Theme; label: string; tone?: "warning" | "success" | "danger" | "muted" }) {
  const c = theme.colors;
  const color =
    tone === "warning" ? c.statusWarning : tone === "success" ? c.statusSuccess : tone === "danger" ? c.statusDanger : c.foregroundMuted;
  return (
    <View style={{ borderWidth: 1, borderColor: color, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1 }}>
      <Text style={{ color, fontSize: 11 }}>{label}</Text>
    </View>
  );
}

export function GroupHeader({ theme, project, workspace }: { theme: Theme; project: string; workspace?: string }) {
  const c = theme.colors;
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6, marginTop: 10, marginBottom: 4 }}>
      <Text style={{ color: c.foreground, fontSize: 13, fontWeight: "600" }} numberOfLines={1}>
        {project}
      </Text>
      {workspace ? (
        <Text style={{ color: c.foregroundMuted, fontSize: 12, flexShrink: 1 }} numberOfLines={1}>
          / {workspace}
        </Text>
      ) : null}
    </View>
  );
}

export function Row({
  theme,
  onPress,
  accessibilityLabel,
  children,
}: {
  theme: Theme;
  onPress?: () => void;
  accessibilityLabel: string;
  children: ReactNode;
}) {
  const c = theme.colors;
  const style = {
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    backgroundColor: c.surface1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 6,
    gap: 3,
  } as const;
  if (!onPress) return <View style={style}>{children}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={style}>
      {children}
    </Pressable>
  );
}

export function TextButton({ theme, label, onPress }: { theme: Theme; label: string; onPress(): void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6}>
      <Text style={{ color: theme.colors.accent, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
}

/** 件数と一言説明のカード。押すと選択 (一覧の絞り込み) を切り替える。0 件は薄くする。 */
export function SummaryCard({
  theme,
  compact,
  label,
  count,
  tone,
  selected,
  onPress,
}: {
  theme: Theme;
  compact: boolean;
  label: string;
  count: number;
  tone: "warning" | "danger" | "neutral";
  selected: boolean;
  onPress(): void;
}) {
  const c = theme.colors;
  const accent = count > 0 && tone === "danger" ? c.statusDanger : count > 0 && tone === "warning" ? c.statusWarning : c.foreground;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${count} 件`}
      accessibilityState={{ selected }}
      style={{
        flexGrow: 1,
        flexBasis: compact ? 140 : 180,
        minWidth: 0,
        gap: 2,
        paddingVertical: compact ? 6 : 10,
        paddingHorizontal: compact ? 8 : 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: selected ? c.accent : c.border,
        backgroundColor: selected ? c.surface2 : c.surface1,
        opacity: count === 0 && !selected ? 0.6 : 1,
      }}
    >
      <Text numberOfLines={1} style={{ color: c.foregroundMuted, fontSize: 12 }}>
        {label}
      </Text>
      <Text style={[{ color: accent, fontSize: compact ? 18 : 22, fontWeight: "600" }, TABULAR]}>{count}</Text>
    </Pressable>
  );
}
