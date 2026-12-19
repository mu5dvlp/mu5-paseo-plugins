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
  closingIssues: number[];
};

const isLive = (x: Item) => x.state === "open" || x.state === "draft";

/** The newest live (open / draft) pull request, else the newest merged / closed one. */
function pickBest(candidates: Iterable<Item>): Item | null {
  let best: Item | null = null;
  for (const pr of candidates) {
    if (!best) {
      best = pr;
    } else if (isLive(pr) !== isLive(best)) {
      if (isLive(pr)) best = pr;
    } else if (pr.updatedAt > best.updatedAt) {
      best = pr;
    }
  }
  return best;
}

/** The first `#123` in the title: `#` right before the digits, digits not followed by another digit. */
function issueNumberFromTitle(title: string): number | null {
  const match = /#(\d+)(?!\d)/.exec(title);
  return match ? Number(match[1]) : null;
}

function pickPullRequest(list: readonly Item[], branch: string | null, issue: number | null): Item | null {
  if (branch) {
    const byBranch = pickBest(list.filter((pr) => pr.headRefName === branch));
    if (byBranch) return byBranch;
  }
  if (issue === null) return null;
  const segment = new RegExp(`(^|/)${issue}(-|_|$)`);
  return pickBest(
    list.filter(
      (pr) => pr.number === issue || pr.closingIssues.includes(issue) || segment.test(pr.headRefName),
    ),
  );
}

/**
 * The pull request for the workspace's branch, falling back to the issue number written as `#N`
 * in the display title (a local workspace on a detached HEAD, work in another worktree). One query per host + project, shared by all rows
 * through the react-query cache. Null while loading, on error, or when nothing matches.
 */
export function useWorkspacePullRequest(
  workspace: PluginWorkspaceSnapshot | null,
  title: string,
  enabled: boolean,
): Item | null {
  const list = useRpc(pullRequestsRpc);
  const branch = workspace?.branch ?? null;
  const issue = useMemo(() => issueNumberFromTitle(title), [title]);
  const hostId = workspace?.hostId ?? "";
  const projectId = workspace?.projectId ?? "";
  const query = useQuery({
    queryKey: ["pull-requests", hostId, projectId],
    queryFn: () => list({ projectId }),
    enabled: enabled && !!workspace && (!!branch || issue !== null),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const pullRequests = query.data?.pullRequests;
  return useMemo(
    () => (pullRequests ? pickPullRequest(pullRequests, branch, issue) : null),
    [pullRequests, branch, issue],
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
