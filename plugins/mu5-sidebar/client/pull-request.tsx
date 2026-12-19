import { useRpc, type PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Linking, Platform, Pressable, Text, View } from "react-native";
import { pullRequestRpc, pullRequestsRpc } from "../shared/pull-requests";
import { scaled } from "./text-scale";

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

/** Workspace metadata key holding the manually linked PR numbers (`number[]`). */
export const PULL_REQUESTS_METADATA_KEY = "mu5-sidebar.pullRequests";
export const MAX_LINKED_PULL_REQUESTS = 10;

/** Reads the linked numbers defensively: non-integers, non-positive and duplicates are dropped. */
export function readLinkedPullRequests(metadata: Readonly<Record<string, unknown>> | null | undefined): number[] {
  const raw = metadata?.[PULL_REQUESTS_METADATA_KEY];
  if (!Array.isArray(raw)) return [];
  const result: number[] = [];
  for (const value of raw) {
    if (typeof value === "number" && Number.isInteger(value) && value > 0 && !result.includes(value)) {
      result.push(value);
    }
  }
  return result.slice(0, MAX_LINKED_PULL_REQUESTS);
}

/** Accepts `123`, `#123` or a GitHub PR URL; returns the number or null. */
export function parsePullRequestInput(input: string): number | null {
  const text = input.trim();
  const match = /^#?(\d+)$/.exec(text) ?? /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/(\d+)(?:[/?#].*)?$/.exec(text);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/**
 * The workspace's pull requests: the one matching its branch (if any) first, then the manually
 * linked ones, deduped by number. The list query is shared per host + project through the
 * react-query cache; linked numbers missing from it are fetched one by one with `pull_request.get`.
 */
export function useWorkspacePullRequests(
  workspace: PluginWorkspaceSnapshot | null,
  enabled: boolean,
): Item[] {
  const list = useRpc(pullRequestsRpc);
  const get = useRpc(pullRequestRpc);
  const branch = workspace?.branch ?? null;
  const hostId = workspace?.hostId ?? "";
  const projectId = workspace?.projectId ?? "";
  const metadata = workspace?.metadata;
  const linked = useMemo(() => readLinkedPullRequests(metadata), [metadata]);
  const query = useQuery({
    queryKey: ["pull-requests", hostId, projectId],
    queryFn: () => list({ projectId }),
    enabled: enabled && !!workspace && (!!branch || linked.length > 0),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const pullRequests = query.data?.pullRequests;
  const fromList = useMemo(
    () => new Map((pullRequests ?? []).map((pr) => [pr.number, pr] as const)),
    [pullRequests],
  );
  const singles = useQueries({
    queries: linked.map((number) => ({
      queryKey: ["pull-request", hostId, projectId, number],
      queryFn: () => get({ projectId, number }),
      // Wait for the list so numbers it already contains are not fetched twice.
      enabled: enabled && !!workspace && query.isFetched && !fromList.has(number),
      staleTime: 60_000,
      refetchInterval: 120_000,
    })),
  });
  const singleItems = singles.map((single) => single.data?.pullRequest ?? null);
  // Not memoized: the number of linked queries varies, and the result is a few small items.
  const result: Item[] = [];
  const seen = new Set<number>();
  const add = (pr: Item | null) => {
    if (!pr || seen.has(pr.number)) return;
    seen.add(pr.number);
    result.push(pr);
  };
  if (pullRequests && branch) add(pickPullRequest(pullRequests, branch));
  linked.forEach((number, index) => add(fromList.get(number) ?? singleItems[index] ?? null));
  return result;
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
  textScale,
}: {
  pullRequest: Item;
  theme: PluginSidebarViewProps["theme"];
  numberOfLines: 1 | undefined;
  textScale: number;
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
        <Text numberOfLines={numberOfLines} style={{ color, fontSize: scaled(textScale, 11), lineHeight: scaled(textScale, 14) }}>
          #{pullRequest.number} {pullRequest.title}
        </Text>
      </View>
    </Pressable>
  );
}
