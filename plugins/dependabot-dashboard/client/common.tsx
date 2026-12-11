import type { PluginHostProps } from "@getpaseo/plugin/client";
import { openExternalUrl } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, Text, View, type TextStyle } from "react-native";
import type { Severity } from "../shared/alerts";
import { isHttpsUrl } from "./filter";

export type Theme = PluginHostProps["theme"];

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "緊急",
  high: "高",
  moderate: "中",
  low: "低",
};

export const TABULAR: TextStyle = { fontVariant: ["tabular-nums"] };

/** 深刻度の見た目。色だけに頼らず、呼び出し側で必ず文字も出す。 */
export function severityColors(theme: Theme, severity: Severity) {
  const c = theme.colors;
  switch (severity) {
    case "critical":
      return { backgroundColor: c.statusDanger, borderColor: c.statusDanger, color: c.surface0 };
    case "high":
      return { backgroundColor: "transparent", borderColor: c.statusDanger, color: c.statusDanger };
    case "moderate":
      return { backgroundColor: "transparent", borderColor: c.statusWarning, color: c.statusWarning };
    case "low":
      return { backgroundColor: "transparent", borderColor: c.foregroundMuted, color: c.foregroundMuted };
  }
}

export function SeverityBadge({
  theme,
  severity,
  count,
}: {
  theme: Theme;
  severity: Severity;
  count?: number;
}) {
  const colors = severityColors(theme, severity);
  return (
    <View
      style={{
        borderWidth: 1,
        borderRadius: 4,
        paddingHorizontal: 5,
        paddingVertical: 1,
        backgroundColor: colors.backgroundColor,
        borderColor: colors.borderColor,
      }}
    >
      <Text style={[{ fontSize: 11, fontWeight: "600", color: colors.color }, TABULAR]} numberOfLines={1}>
        {count === undefined ? SEVERITY_LABEL[severity] : `${SEVERITY_LABEL[severity]} ${count}`}
      </Text>
    </View>
  );
}

export function Chip({
  theme,
  label,
  count,
  selected,
  onPress,
}: {
  theme: Theme;
  label: string;
  count?: number;
  selected: boolean;
  onPress(): void;
}) {
  const c = theme.colors;
  const text = count === undefined ? label : `${label} ${count}`;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityState={{ selected }}
      style={{
        borderWidth: 1,
        borderRadius: 999,
        paddingHorizontal: 10,
        paddingVertical: 4,
        backgroundColor: selected ? c.accent : "transparent",
        borderColor: selected ? c.accent : c.border,
      }}
    >
      <Text
        numberOfLines={1}
        style={[{ fontSize: 12, color: selected ? c.accentForeground : c.foregroundMuted }, TABULAR]}
      >
        {text}
      </Text>
    </Pressable>
  );
}

/** 外部 URL を開く。https 以外と失敗は toast で知らせる。 */
export function useOpenUrl() {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  return useCallback((url: string) => {
    if (!isHttpsUrl(url)) {
      toastRef.current.error("https 以外のリンクは開きません");
      return;
    }
    openExternalUrl(url).catch(() => toastRef.current.error("リンクを開けませんでした"));
  }, []);
}

/** 相対時刻の表示を更新するための現在時刻。 */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
