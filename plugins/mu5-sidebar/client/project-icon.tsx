import { useRpc, type PluginSidebarViewProps } from "@getpaseo/plugin/client";
import type { PluginProjectSnapshot } from "@getpaseo/plugin";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Image, Text, View } from "react-native";
import { projectIconRpc } from "../shared/project-icon";
import { scaled } from "./text-scale";

const BASE_SIZE = 16;

export function ProjectIcon({
  project,
  theme,
  textScale = 1,
}: {
  project: PluginProjectSnapshot;
  theme: PluginSidebarViewProps["theme"];
  /** Sidebar text scale; the box grows with it (never below 16) so the initial letter fits. */
  textScale?: number;
}) {
  const SIZE = Math.max(BASE_SIZE, scaled(textScale, BASE_SIZE));
  const getIcon = useRpc(projectIconRpc);
  const [failed, setFailed] = useState(false);
  const icon = useQuery({
    // iconRevision is null until Paseo reports one for automatic icons, so fetch regardless;
    // it changes when the icon changes, which refetches.
    queryKey: ["project-icon", project.hostId, project.ref.id, project.iconRevision],
    queryFn: () => getIcon({ projectId: project.ref.id }),
    staleTime: Infinity,
  });
  const uri = icon.data?.uri;
  if (uri && !failed) {
    return (
      <Image
        source={{ uri }}
        style={{ width: SIZE, height: SIZE, borderRadius: 4 }}
        resizeMode="cover"
        onError={() => setFailed(true)}
        accessibilityIgnoresInvertColors
      />
    );
  }
  const initial = Array.from(project.displayName.trim())[0]?.toUpperCase() ?? "?";
  return (
    <View
      style={{
        width: SIZE,
        height: SIZE,
        borderRadius: 4,
        backgroundColor: theme.colors.surface2,
        borderWidth: 1,
        borderColor: theme.colors.border,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: scaled(textScale, 9), fontWeight: "700", lineHeight: scaled(textScale, 11) }}>
        {initial}
      </Text>
    </View>
  );
}
