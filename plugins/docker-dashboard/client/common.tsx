import type { PluginHostProps } from "@getpaseo/plugin/client";
import { ActivityIndicator, Platform, Pressable, Text, View, type TextStyle } from "react-native";
import { isActive, type ContainerState } from "../shared/docker";

export type Theme = PluginHostProps["theme"];

export const TABULAR: TextStyle = { fontVariant: ["tabular-nums"] };

export const MONO: TextStyle = {
  fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
};

/** 状態の色。色だけに頼らないので、呼び出し側で必ず状態の文字も出す。 */
export function stateColor(theme: Theme, state: ContainerState): string {
  const c = theme.colors;
  switch (state) {
    case "running":
      return c.statusSuccess;
    case "restarting":
    case "paused":
    case "removing":
      return c.statusWarning;
    case "dead":
      return c.statusDanger;
    default:
      return c.foregroundMuted;
  }
}

/** 実行中は塗り、それ以外は枠だけにして、色が見えなくても区別できるようにする。 */
export function StateDot({ theme, state }: { theme: Theme; state: ContainerState }) {
  const color = stateColor(theme, state);
  return (
    <View
      style={{
        width: 10,
        height: 10,
        borderRadius: 5,
        borderWidth: 2,
        borderColor: color,
        backgroundColor: isActive(state) && state !== "paused" ? color : "transparent",
      }}
    />
  );
}

export function SmallButton({
  theme,
  label,
  onPress,
  disabled,
  busy,
  accessibilityLabel,
}: {
  theme: Theme;
  label: string;
  onPress(): void;
  disabled?: boolean;
  busy?: boolean;
  accessibilityLabel?: string;
}) {
  const c = theme.colors;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: 6,
        paddingHorizontal: 9,
        paddingVertical: 4,
        opacity: disabled && !busy ? 0.4 : 1,
      }}
    >
      {busy ? <ActivityIndicator size="small" color={c.foregroundMuted} /> : null}
      <Text style={{ color: c.foreground, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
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
        {label}
      </Text>
    </Pressable>
  );
}

/** ポート表記を短くする。`0.0.0.0:` を省き、IPv4 と同じ内容の `[::]:` は出さない。 */
export function formatPorts(ports: string): string {
  const entries = ports
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  const v4 = new Set(entries.filter((e) => !e.startsWith("[::]:")).map((e) => e.replace(/^0\.0\.0\.0:/, "")));
  const result: string[] = [];
  for (const entry of entries) {
    const shortened = entry.replace(/^0\.0\.0\.0:/, "").replace(/^\[::\]:/, "");
    if (entry.startsWith("[::]:") && v4.has(shortened)) continue;
    if (!result.includes(shortened)) result.push(shortened);
  }
  return result.join(", ");
}
