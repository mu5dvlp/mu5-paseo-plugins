import type { PluginHostProps } from "@getpaseo/plugin/client";
import { copyText, Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, Text } from "react-native";

type Theme = PluginHostProps["theme"];

/** 値をクリップボードにコピーする小さなボタン。押したあと少しのあいだ結果を出す。 */
export function CopyButton({ theme, value, label }: { theme: Theme; value: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 1500);
    return () => clearTimeout(timer);
  }, [state]);

  const color = state === "failed" ? theme.colors.statusDanger : theme.colors.foregroundMuted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}をコピー`}
      hitSlop={6}
      onPress={() => {
        copyText(value).then(
          () => setState("copied"),
          () => setState("failed"),
        );
      }}
      style={{ flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 4, paddingVertical: 2 }}
    >
      <Icon name={state === "copied" ? "Check" : "Copy"} size={12} color={color} />
      {state !== "idle" ? (
        <Text style={{ color, fontSize: 11 }}>{state === "copied" ? "コピーしました" : "コピーできません"}</Text>
      ) : null}
    </Pressable>
  );
}
