import { useRpc, usePaseo } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { schedulesRpc } from "../shared/schedules";
import { buildSnapshot, type AgentEntry, type WorkspaceEntry } from "./model";

const PAGE = 200;
const MAX_PAGES = 10;

/** 画面を開いている間の取り直し間隔。 */
export const SCREEN_INTERVAL_MS = 4_000;
/** サイドバーだけのときの間隔。 */
export const SIDEBAR_INTERVAL_MS = 15_000;

export const SNAPSHOT_KEY = ["activity", "snapshot"] as const;
export const SCHEDULES_KEY = ["activity", "schedules"] as const;

/**
 * エージェントとワークスペースの現在の状態。補助エージェントとバックグラウンドのワークスペースも含める。
 * サイドバーと画面で同じキーを共有し、短いほうの間隔で取り直す。
 */
export function useSnapshot(intervalMs: number) {
  const paseo = usePaseo();
  return useQuery({
    queryKey: SNAPSHOT_KEY,
    queryFn: async () => {
      const agents: AgentEntry[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < MAX_PAGES; i += 1) {
        const page: Awaited<ReturnType<typeof paseo.agents.list>> = await paseo.agents.list({ scope: "active", includeBackground: true, page: { limit: PAGE, cursor } });
        agents.push(...page.entries);
        if (!page.pageInfo.hasMore || !page.pageInfo.nextCursor) break;
        cursor = page.pageInfo.nextCursor;
      }
      const workspaces: WorkspaceEntry[] = [];
      cursor = undefined;
      for (let i = 0; i < MAX_PAGES; i += 1) {
        const page: Awaited<ReturnType<typeof paseo.workspaces.list>> = await paseo.workspaces.list({ includeBackground: true, page: { limit: PAGE, cursor } });
        workspaces.push(...page.entries);
        if (!page.pageInfo.hasMore || !page.pageInfo.nextCursor) break;
        cursor = page.pageInfo.nextCursor;
      }
      return buildSnapshot(agents, workspaces, Date.now());
    },
    refetchInterval: intervalMs,
    refetchOnWindowFocus: true,
    staleTime: 1_000,
    retry: false,
  });
}

export function useSchedules(enabled: boolean) {
  const fetchSchedules = useRpc(schedulesRpc);
  return useQuery({
    queryKey: SCHEDULES_KEY,
    queryFn: async () => {
      const result = await fetchSchedules({});
      if (!result.ok) throw new Error(result.error);
      return result.schedules;
    },
    enabled,
    refetchInterval: 30_000,
    staleTime: 5_000,
    retry: false,
  });
}
