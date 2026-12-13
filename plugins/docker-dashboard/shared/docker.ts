import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const STATES = ["running", "exited", "restarting", "paused", "created", "dead", "removing"] as const;
export const stateSchema = z.enum(STATES);
export type ContainerState = z.infer<typeof stateSchema>;

/** コンテナ ID (フル or 短縮)。サーバー側でも同じ形式を検証する。 */
export const CONTAINER_ID_PATTERN = /^[0-9a-f]{12,64}$/;
/** compose のプロジェクト名。 */
export const PROJECT_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;

export const containerSchema = z.object({
  /** `--no-trunc` のフル ID。操作と取得にはこれを使う。 */
  id: z.string(),
  /** 先頭 12 桁。表示用。 */
  shortId: z.string(),
  name: z.string(),
  image: z.string(),
  state: stateSchema,
  /** `Up 5 minutes (healthy)` のような docker の表記。 */
  status: z.string(),
  /** `0.0.0.0:8000->8000/tcp, ...` のまま。 */
  ports: z.string(),
  /** compose のサービス名。compose 管理でなければ無い。 */
  service: z.string().optional(),
  containerNumber: z.number().int().optional(),
  /** docker の表記 (`2026-12-12 23:16:19 +0900 JST`)。 */
  createdAt: z.string(),
});
export type Container = z.infer<typeof containerSchema>;

export const projectSchema = z.object({
  name: z.string(),
  /** ラベル `com.docker.compose.project.working_dir`。停止中でコンテナが無いときは設定ファイルの場所から推定。 */
  workingDir: z.string().optional(),
  configFiles: z.array(z.string()),
  /** サービス名 → 番号の順。 */
  containers: z.array(containerSchema),
  running: z.number().int(),
  total: z.number().int(),
});
export type ComposeProject = z.infer<typeof projectSchema>;

const failure = z.object({ ok: z.literal(false), error: z.string() });

export const overviewSchema = z.object({
  ok: z.literal(true),
  projects: z.array(projectSchema),
  /** compose のラベルが無いコンテナ。 */
  standalone: z.array(containerSchema),
  /** 取得時刻 (ISO 8601)。 */
  fetchedAt: z.string(),
});
export type DockerOverview = z.infer<typeof overviewSchema>;

export const overviewRpc = defineRpc({
  name: "docker.overview",
  input: z.object({}),
  output: z.discriminatedUnion("ok", [overviewSchema, failure]),
});

export const imageSchema = z.object({
  repository: z.string(),
  tag: z.string(),
  id: z.string(),
  size: z.string(),
  createdSince: z.string(),
});
export type DockerImage = z.infer<typeof imageSchema>;

export const imagesRpc = defineRpc({
  name: "docker.images",
  input: z.object({}),
  output: z.discriminatedUnion("ok", [z.object({ ok: z.literal(true), images: z.array(imageSchema) }), failure]),
});

export const volumeSchema = z.object({
  name: z.string(),
  driver: z.string(),
  scope: z.string(),
  /** compose のプロジェクトラベル。 */
  project: z.string().optional(),
});
export type DockerVolume = z.infer<typeof volumeSchema>;

export const volumesRpc = defineRpc({
  name: "docker.volumes",
  input: z.object({}),
  output: z.discriminatedUnion("ok", [z.object({ ok: z.literal(true), volumes: z.array(volumeSchema) }), failure]),
});

export const networkSchema = z.object({
  id: z.string(),
  name: z.string(),
  driver: z.string(),
  scope: z.string(),
  project: z.string().optional(),
});
export type DockerNetwork = z.infer<typeof networkSchema>;

export const networksRpc = defineRpc({
  name: "docker.networks",
  input: z.object({}),
  output: z.discriminatedUnion("ok", [z.object({ ok: z.literal(true), networks: z.array(networkSchema) }), failure]),
});

export const actionSchema = z.enum(["start", "stop", "restart"]);
export type DockerAction = z.infer<typeof actionSchema>;

const actionResult = z.discriminatedUnion("ok", [z.object({ ok: z.literal(true) }), failure]);

export const containerActionRpc = defineRpc({
  name: "docker.container.action",
  input: z.object({ id: z.string().regex(CONTAINER_ID_PATTERN), action: actionSchema }),
  output: actionResult,
});

export const projectActionRpc = defineRpc({
  name: "docker.project.action",
  input: z.object({ project: z.string().regex(PROJECT_NAME_PATTERN), action: actionSchema }),
  output: actionResult,
});

export const LOG_TAIL_DEFAULT = 200;
export const LOG_TAIL_MAX = 2000;

export const logsRpc = defineRpc({
  name: "docker.logs",
  input: z.object({
    id: z.string().regex(CONTAINER_ID_PATTERN),
    tail: z.number().int().min(1).max(LOG_TAIL_MAX).default(LOG_TAIL_DEFAULT),
  }),
  output: z.discriminatedUnion("ok", [
    z.object({
      ok: z.literal(true),
      text: z.string(),
      /** 末尾 200KB に切り詰めた。 */
      truncated: z.boolean(),
    }),
    failure,
  ]),
});

export const dockerSettings = defineSettings({
  id: "docker",
  scope: "host",
  version: 1,
  schema: z.object({
    /** docker 実行ファイルのパス。空なら PATH と一般的なインストール先から自動検出。 */
    dockerPath: z.string().default(""),
    /** 一覧を取り直す間隔 (秒)。0 で自動更新しない。 */
    refreshSeconds: z.number().int().min(0).max(3600).default(5),
  }),
});
export type DockerSettings = z.infer<typeof dockerSettings.schema>;

export const STATE_LABEL: Record<ContainerState, string> = {
  running: "実行中",
  exited: "停止",
  restarting: "再起動中",
  paused: "一時停止",
  created: "作成済み",
  dead: "異常終了",
  removing: "削除中",
};

/** 実行中とみなす状態 (停止ボタンが有効)。 */
export function isActive(state: ContainerState): boolean {
  return state === "running" || state === "restarting" || state === "paused";
}
