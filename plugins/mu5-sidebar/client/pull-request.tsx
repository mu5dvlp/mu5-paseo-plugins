import { useRpc, type PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Linking, Platform, Pressable, Text, View } from "react-native";
import { pullRequestsRpc } from "../shared/pull-requests";

// Paseo's theme has no purple token; this is GitHub's "merged" color.
const MERGED_COLOR = "#a371f7";

const ICONS = {
  open: "GitPullRequest",
  draft: "GitPullRequestDraft",
  merged: "GitMerge",
  closed: "GitPullRequestClosed",
} as const;

type Item = {
  number: number;
  title: string;
  url: string;
  state: keyof typeof ICONS;
  headRefName: string;
  updatedAt: string;
};

function pickPullRequest(list: readonly Item[], branch: string): Item | null {
  let best: Item | null = null;
  for (const pr of list) {
    if (pr.headRefName !== branch) continue;
    if (!best) {
      best = pr;
      continue;
    }
    const live = (x: Item) => x.state === "open" || x.state === "draft";
    if (live(pr) !== live(best)) {
      if (live(pr)) best = pr;
    } else if (pr.updatedAt > best.updatedAt) {
      best = pr;
    }
  }
  return best;
}

/**
 * The pull request for the workspace's branch. One query per host + project, shared by all rows
 * through the react-query cache. Null while loading, on error, or when nothing matches.
 */
export function useWorkspacePullRequest(
  workspace: PluginWorkspaceSnapshot | null,
  enabled: boolean,
): Item | null {
  const list = useRpc(pullRequestsRpc);
  const branch = workspace?.branch ?? null;
  const hostId = workspace?.hostId ?? "";
  const projectId = workspace?.projectId ?? "";
  const query = useQuery({
    queryKey: ["pull-requests", hostId, projectId],
    queryFn: () => list({ projectId }),
    enabled: enabled && !!workspace && !!branch,
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const pullRequests = query.data?.pullRequests;
  return useMemo(
    () => (pullRequests && branch ? pickPullRequest(pullRequests, branch) : null),
    [pullRequests, branch],
  );
}

const STOP_PROPAGATION_PROPS = (
  Platform.OS === "web"
    ? { onClick: (event: { stopPropagation(): void }) => event.stopPropagation() }
    : {}
) as object;

export function PullRequestLine({
  pullRequest,
  theme,
  numberOfLines,
}: {
  pullRequest: Item;
  theme: PluginSidebarViewProps["theme"];
  numberOfLines: 1 | undefined;
}) {
  const color =
    pullRequest.state === "open"
      ? theme.colors.statusSuccess
      : pullRequest.state === "draft"
        ? theme.colors.foregroundMuted
        : pullRequest.state === "merged"
          ? MERGED_COLOR
          : theme.colors.statusDanger;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open pull request #${pullRequest.number}`}
      onPress={() => void Linking.openURL(pullRequest.url)}
      {...STOP_PROPAGATION_PROPS}
      style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 1 }}
    >
      <Icon name={ICONS[pullRequest.state]} size={11} color={color} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={numberOfLines} style={{ color, fontSize: 11, lineHeight: 14 }}>
          #{pullRequest.number} {pullRequest.title}
        </Text>
      </View>
    </Pressable>
  );
}
