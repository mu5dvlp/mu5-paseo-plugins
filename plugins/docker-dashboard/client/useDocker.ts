import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import {
  containerActionRpc,
  dockerSettings,
  imagesRpc,
  logsRpc,
  networksRpc,
  overviewRpc,
  projectActionRpc,
  volumesRpc,
  type DockerAction,
} from "../shared/docker";
import type { ResourceItem } from "./filter";

export const OVERVIEW_KEY = ["docker", "overview"] as const;
export type ResourceKind = "images" | "volumes" | "networks";

const ACTION_LABEL: Record<DockerAction, string> = { start: "起動", stop: "停止", restart: "再起動" };

type Failable = { ok: true } | { ok: false; error: string };

function unwrap<T extends Failable>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error((result as { error: string }).error);
  return result as Extract<T, { ok: true }>;
}

/** 設定の自動更新の間隔 (ミリ秒)。0 なら自動更新しない。 */
function useIntervalMs(minimumSeconds = 0): number | false {
  const settings = useSettings(dockerSettings);
  const seconds = settings.status === "ready" ? settings.values.refreshSeconds : 5;
  return seconds <= 0 ? false : Math.max(seconds, minimumSeconds) * 1000;
}

/**
 * サイドバーと画面で同じキーを共有する。取り直すのはこのフックを使うコンポーネントが表示されている間だけ。
 * `background` (サイドバー) は画面を開いていないときの間隔を 30 秒以上に抑える。
 */
export function useOverview(background = false) {
  const fetchOverview = useRpc(overviewRpc);
  const interval = useIntervalMs(background ? 30 : 0);
  return useQuery({
    queryKey: OVERVIEW_KEY,
    queryFn: async () => unwrap(await fetchOverview({})),
    refetchInterval: interval,
    refetchOnWindowFocus: true,
    staleTime: 1_000,
    retry: false,
  });
}

export function useResource(kind: ResourceKind, enabled: boolean) {
  const images = useRpc(imagesRpc);
  const volumes = useRpc(volumesRpc);
  const networks = useRpc(networksRpc);
  const interval = useIntervalMs();
  return useQuery({
    queryKey: ["docker", kind] as const,
    enabled,
    refetchInterval: interval,
    staleTime: 1_000,
    retry: false,
    queryFn: async (): Promise<ResourceItem[]> => {
      if (kind === "images") {
        return unwrap(await images({})).images.map((image, index) => ({
          key: `${image.id}:${image.repository}:${image.tag}:${index}`,
          title: image.repository === "<none>" ? `<none> (${image.id})` : `${image.repository}:${image.tag}`,
          subtitle: [image.id, image.size, image.createdSince].filter(Boolean).join(" · "),
        }));
      }
      if (kind === "volumes") {
        return unwrap(await volumes({})).volumes.map((volume) => ({
          key: volume.name,
          title: volume.name,
          subtitle: [volume.driver, volume.scope, volume.project ? `プロジェクト ${volume.project}` : ""].filter(Boolean).join(" · "),
        }));
      }
      return unwrap(await networks({})).networks.map((network) => ({
        key: network.id || network.name,
        title: network.name,
        subtitle: [network.driver, network.scope, network.project ? `プロジェクト ${network.project}` : ""].filter(Boolean).join(" · "),
      }));
    },
  });
}

export function useLogs(id: string, tail: number) {
  const fetchLogs = useRpc(logsRpc);
  return useQuery({
    queryKey: ["docker", "logs", id, tail] as const,
    queryFn: async () => unwrap(await fetchLogs({ id, tail })),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

/**
 * 起動・停止・再起動。実行中のキー (`c:<id>` / `p:<name>`) と、その操作を持つ。
 * 終わったら概要を取り直し、取り直しが済むまで busy のままにする。
 */
export function useDockerActions() {
  const containerAction = useRpc(containerActionRpc);
  const projectAction = useRpc(projectActionRpc);
  const queryClient = useQueryClient();
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [busy, setBusy] = useState<ReadonlyMap<string, DockerAction>>(new Map());
  const [error, setError] = useState<string | undefined>();

  const run = useCallback(
    async (key: string, action: DockerAction, label: string, call: () => Promise<Failable>) => {
      setError(undefined);
      setBusy((prev) => new Map(prev).set(key, action));
      try {
        const result = await call();
        if (result.ok) toastRef.current.show(`${label}を${ACTION_LABEL[action]}しました`, { variant: "success" });
        else setError(`${label}の${ACTION_LABEL[action]}に失敗しました: ${result.error}`);
      } catch (cause) {
        setError(`${label}の${ACTION_LABEL[action]}に失敗しました: ${cause instanceof Error ? cause.message : String(cause)}`);
      } finally {
        await queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY }).catch(() => undefined);
        setBusy((prev) => {
          const next = new Map(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [queryClient],
  );

  const container = useCallback(
    (id: string, label: string, action: DockerAction) => run(`c:${id}`, action, label, () => containerAction({ id, action })),
    [run, containerAction],
  );
  const project = useCallback(
    (name: string, action: DockerAction) => run(`p:${name}`, action, `プロジェクト ${name}`, () => projectAction({ project: name, action })),
    [run, projectAction],
  );
  const clearError = useCallback(() => setError(undefined), []);
  return { busy, error, clearError, container, project };
}
