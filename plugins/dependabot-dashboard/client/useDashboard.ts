import { useRpc } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { overviewRpc, refreshRpc, snapshotRpc, type Overview } from "../shared/alerts";

export const OVERVIEW_KEY = ["dependabot", "overview"] as const;

/** サイドバーと画面で同じキーを共有する。取得中は 2 秒、普段は 60 秒ごとに取り直す。 */
export function useOverview() {
  const fetchOverview = useRpc(overviewRpc);
  return useQuery({
    queryKey: OVERVIEW_KEY,
    queryFn: () => fetchOverview({}),
    refetchInterval: (query) => (query.state.data?.refreshing ? 2_000 : 60_000),
    refetchOnWindowFocus: true,
    staleTime: 1_000,
  });
}

/**
 * 最後の取得結果。fetchedAt が変わると読み直す。
 * 読み込み中は前のデータを残すが、アカウントが違うものは残さない。
 */
export function useSnapshot(fetchedAt: string | undefined, login: string | undefined) {
  const fetchSnapshot = useRpc(snapshotRpc);
  return useQuery({
    queryKey: ["dependabot", "snapshot", login ?? "", fetchedAt ?? ""] as const,
    queryFn: () => fetchSnapshot({}),
    enabled: !!fetchedAt && !!login,
    staleTime: Number.POSITIVE_INFINITY,
    // 取得の切り替わり直後は null が返ることがあるので、少し待って取り直す。
    refetchInterval: (query) => (query.state.data === null ? 3_000 : false),
    placeholderData: (previous, previousQuery) =>
      previousQuery && previousQuery.queryKey[2] === (login ?? "") ? previous : undefined,
  });
}

export function useRefresh() {
  const refresh = useRpc(refreshRpc);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => refresh({}),
    onSuccess: (overview: Overview) => queryClient.setQueryData(OVERVIEW_KEY, overview),
  });
}
