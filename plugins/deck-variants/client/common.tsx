import type { PluginHostProps } from "@getpaseo/plugin/client";
import { Platform, Pressable, Text, View, type TextStyle } from "react-native";
import type { VariantState } from "../shared/variants";

export type Theme = PluginHostProps["theme"];

// web で generic の monospace だけにすると、日本語環境では見劣りする書体になる
export const MONO: TextStyle = {
  fontFamily: Platform.select({
    ios: "Menlo",
    android: "monospace",
    default: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  }),
};

/** 行内の変更部分。入れ子の Text は書体を引き継がないので、MONO と一緒に指定する。 */
export const HIGHLIGHT: TextStyle = { fontWeight: "700", textDecorationLine: "underline" };

export function stateBadge(theme: Theme, state: VariantState): { label: string; color: string } {
  const c = theme.colors;
  switch (state) {
    case "synced":
      return { label: "✓ 最新", color: c.statusSuccess };
    case "behind":
      return { label: "! 未取り込みあり", color: c.statusWarning };
    case "base-missing":
      return { label: "× 本家なし", color: c.statusDanger };
    case "snapshot-missing":
      return { label: "× 取り込み済みの版なし", color: c.statusDanger };
  }
}

export function Chip({
  theme,
  label,
  selected,
  onPress,
}: {
  theme: Theme;
  label: string;
  selected: boolean;
  onPress(): void;
}) {
  const c = theme.colors;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={{
        borderWidth: 1,
        borderRadius: 999,
        paddingHorizontal: 12,
        paddingVertical: 5,
        backgroundColor: selected ? c.accent : "transparent",
        borderColor: selected ? c.accent : c.border,
      }}
    >
      <Text numberOfLines={1} style={{ fontSize: 12, color: selected ? c.accentForeground : c.foregroundMuted }}>
        {selected ? `✓ ${label}` : label}
      </Text>
    </Pressable>
  );
}

export function SmallButton({ theme, label, onPress }: { theme: Theme; label: string; onPress(): void }) {
  const c = theme.colors;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ borderWidth: 1, borderColor: c.border, borderRadius: 6, paddingHorizontal: 9, paddingVertical: 4 }}
    >
      <Text style={{ color: c.foreground, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
}

export function Message({ theme, title, body, onRetry }: { theme: Theme; title: string; body?: string; onRetry?(): void }) {
  return (
    <View style={{ gap: 8, paddingVertical: 8, alignItems: "flex-start" }}>
      <Text style={{ color: theme.colors.foreground, fontWeight: "600" }}>{title}</Text>
      {body ? <Text style={{ color: theme.colors.foregroundMuted }}>{body}</Text> : null}
      {onRetry ? <SmallButton theme={theme} label="再読み込み" onPress={onRetry} /> : null}
    </View>
  );
}
