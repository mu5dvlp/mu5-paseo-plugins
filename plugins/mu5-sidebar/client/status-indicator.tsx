import type { WorkspaceIndicator } from "@getpaseo/plugin";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { useEffect, useRef } from "react";
import { Animated, Easing, Platform, View } from "react-native";

const SIZE = 10;

function Spinner({ color }: { color: string }) {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 800,
        easing: Easing.linear,
        useNativeDriver: Platform.OS !== "web",
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  return (
    <Animated.View
      accessibilityLabel="Running"
      style={{
        width: SIZE,
        height: SIZE,
        borderRadius: SIZE / 2,
        borderWidth: 1.5,
        borderColor: color,
        borderTopColor: "transparent",
        transform: [{ rotate }],
      }}
    />
  );
}

/** Workspace status: blue spinner while running, colored dot otherwise. */
export function StatusIndicator({
  indicator,
  theme,
}: {
  indicator: WorkspaceIndicator;
  theme: PluginSidebarViewProps["theme"];
}) {
  const c = theme.colors;
  if (indicator === "running") {
    return (
      <View style={{ width: SIZE, height: SIZE }}>
        <Spinner color={c.accent} />
      </View>
    );
  }
  const color =
    indicator === "needs_input"
      ? c.statusWarning
      : indicator === "failed"
        ? c.statusDanger
        : indicator === "attention"
          ? c.statusSuccess
          : null;
  return (
    <View style={{ width: SIZE, height: SIZE, alignItems: "center", justifyContent: "center" }}>
      {/* Idle: a hollow ring. `border` is too faint on dark themes, so use the muted text color. */}
      <View
        style={{
          width: color ? 6 : 7,
          height: color ? 6 : 7,
          borderRadius: color ? 3 : 3.5,
          backgroundColor: color ?? "transparent",
          borderWidth: color ? 0 : 1.5,
          borderColor: c.foregroundMuted,
        }}
      />
    </View>
  );
}
