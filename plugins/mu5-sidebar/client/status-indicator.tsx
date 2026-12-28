import type { WorkspaceIndicator } from "@getpaseo/plugin";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { useEffect, useRef } from "react";
import { Animated, Easing, Platform, View } from "react-native";
import { contrastingColor } from "./follow-up-colors";

const SIZE = 10;
/** The theme has no blue token. */
const WAITING_BLUE = { onLight: "#2563eb", onDark: "#60a5fa" };

function Spinner({ color, label }: { color: string; label: string }) {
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
      accessibilityLabel={label}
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

/**
 * Workspace status: a spinner while the workspace's own agent runs (theme accent) or while only
 * background work or subagents do (blue), colored dot otherwise.
 */
export function StatusIndicator({
  indicator,
  ownRunning,
  waiting,
  theme,
}: {
  indicator: WorkspaceIndicator;
  /** One of the workspace's own agents is running. */
  ownRunning: boolean;
  /** Background work or a subagent (here or in a child workspace) is running. */
  waiting: boolean;
  theme: PluginSidebarViewProps["theme"];
}) {
  const c = theme.colors;
  const needsUser = indicator === "needs_input" || indicator === "failed";
  // Waiting beats the "finished" dot: a parent usually has a finished turn while its children work.
  if (indicator === "running" || (!needsUser && waiting)) {
    const blue = waiting && !(indicator === "running" && ownRunning);
    return (
      <View style={{ width: SIZE, height: SIZE }}>
        <Spinner
          color={blue ? contrastingColor(WAITING_BLUE, c.surface0) : c.accent}
          label={blue ? "Waiting for background work or subagents" : "Running"}
        />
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
