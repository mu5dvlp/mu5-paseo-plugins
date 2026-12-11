import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** 重い順。並べ替えと集計はこの順序を使う。 */
export const SEVERITIES = ["critical", "high", "moderate", "low"] as const;
export const severitySchema = z.enum(SEVERITIES);
export type Severity = z.infer<typeof severitySchema>;

export const severityCountsSchema = z.object({
  critical: z.number().int(),
  high: z.number().int(),
  moderate: z.number().int(),
  low: z.number().int(),
});
export type SeverityCounts = z.infer<typeof severityCountsSchema>;

/** 未対応 (OPEN) の Dependabot アラート 1 件。 */
export const alertSchema = z.object({
  /** リポジトリ内の番号。 */
  number: z.number().int(),
  /** GitHub のアラートページ。 */
  url: z.string(),
  severity: severitySchema,
  packageName: z.string(),
  /** GitHub の表記を小文字にしたもの (npm, pip, go, rust, actions など)。 */
  ecosystem: z.string(),
  summary: z.string(),
  ghsaId: z.string(),
  cveId: z.string().optional(),
  manifestPath: z.string(),
  /** 現在の依存指定 (例: "= 1.2.3")。 */
  requirements: z.string().optional(),
  vulnerableRange: z.string(),
  /** 修正版が出ていなければ無い。 */
  patchedVersion: z.string().optional(),
  scope: z.enum(["runtime", "development"]).optional(),
  /** 判別できない場合は無い。 */
  relationship: z.enum(["direct", "transitive"]).optional(),
  createdAt: z.string(),
  /** Dependabot が作った、開いている PR。 */
  pullRequest: z.object({ number: z.number().int(), url: z.string() }).optional(),
});
export type DependabotAlert = z.infer<typeof alertSchema>;

export const repoAlertsSchema = z.object({
  nameWithOwner: z.string(),
  owner: z.string(),
  name: z.string(),
  url: z.string(),
  isPrivate: z.boolean(),
  isArchived: z.boolean(),
  counts: severityCountsSchema,
  /** 重い順 → パッケージ名 → 番号。 */
  alerts: z.array(alertSchema),
});
export type RepoAlerts = z.infer<typeof repoAlertsSchema>;

/** 1 回の取得結果。 */
export const snapshotSchema = z.object({
  /** 取得完了時刻 (ISO 8601)。クライアントのキャッシュキーにも使う。 */
  fetchedAt: z.string(),
  /** 取得に使った GitHub アカウント。 */
  login: z.string(),
  /** 未対応アラートが 1 件以上あるリポジトリ。深刻なものが多い順。 */
  repos: z.array(repoAlertsSchema),
  /** アラートを確認できて 0 件だったリポジトリの数。 */
  cleanCount: z.number().int(),
  /** Dependabot アラートが無効なリポジトリ (owner/name)。 */
  disabled: z.array(z.string()),
  /** 読み取り権限しかなく、アラートを確認できないリポジトリ (owner/name)。0 件とは限らない。 */
  noAccess: z.array(z.string()),
  /** 一部のリポジトリや組織で取得に失敗したときの説明。 */
  warnings: z.array(z.string()),
});
export type Snapshot = z.infer<typeof snapshotSchema>;

/** サイドバーと画面のポーリング用。アラート本体を含まない。 */
export const overviewSchema = z.object({
  /** まだ一度も取得できていなければ null。 */
  snapshot: z
    .object({ fetchedAt: z.string(), login: z.string(), counts: severityCountsSchema })
    .nullable(),
  refreshing: z.boolean(),
  /** アラート取得の進み具合 (リポジトリ数)。リポジトリ一覧の取得中は無い。 */
  progress: z.object({ done: z.number().int(), total: z.number().int() }).optional(),
  /** 直近の取得が失敗した理由。前回の snapshot は残る。トークンは含まない。 */
  error: z.string().optional(),
});
export type Overview = z.infer<typeof overviewSchema>;

/** 状態を返す。古ければ裏で取得を始める (完了は待たない)。 */
export const overviewRpc = defineRpc({
  name: "dependabot.overview",
  input: z.object({}),
  output: overviewSchema,
});

/** 最後の取得結果を返す。取得は始めない。 */
export const snapshotRpc = defineRpc({
  name: "dependabot.snapshot",
  input: z.object({}),
  output: snapshotSchema.nullable(),
});

/** 取得を始めて、すぐに状態を返す。取得中なら何もしない。 */
export const refreshRpc = defineRpc({
  name: "dependabot.refresh",
  input: z.object({}),
  output: overviewSchema,
});

export const dashboardSettings = defineSettings({
  id: "dashboard",
  scope: "host",
  version: 1,
  schema: z.object({
    /** gh 実行ファイルのパス。空なら PATH と一般的なインストール先から自動検出。 */
    ghPath: z.string().default(""),
    /** 自動で取り直す間隔 (分)。0 で自動更新しない。 */
    refreshIntervalMinutes: z.number().int().min(0).default(30),
    /** アーカイブ済みリポジトリも対象にする。 */
    includeArchived: z.boolean().default(false),
    /** サイドバーの件数に含める深刻度の下限。none なら件数を出さない。 */
    badgeSeverity: z.enum([...SEVERITIES, "none"]).default("low"),
  }),
});
export type DashboardSettings = z.infer<typeof dashboardSettings.schema>;

export function emptyCounts(): SeverityCounts {
  return { critical: 0, high: 0, moderate: 0, low: 0 };
}

export function countAlerts(alerts: readonly Pick<DependabotAlert, "severity">[]): SeverityCounts {
  const counts = emptyCounts();
  for (const alert of alerts) counts[alert.severity] += 1;
  return counts;
}

export function addCounts(a: SeverityCounts, b: SeverityCounts): SeverityCounts {
  return {
    critical: a.critical + b.critical,
    high: a.high + b.high,
    moderate: a.moderate + b.moderate,
    low: a.low + b.low,
  };
}

/** `minimum` 以上の深刻度の合計。 */
export function totalCount(counts: SeverityCounts, minimum: Severity = "low"): number {
  return SEVERITIES.slice(0, SEVERITIES.indexOf(minimum) + 1).reduce((sum, s) => sum + counts[s], 0);
}

/** 深刻なものが多い順に並べる比較関数。 */
export function compareCounts(a: SeverityCounts, b: SeverityCounts): number {
  for (const severity of SEVERITIES) {
    if (a[severity] !== b[severity]) return b[severity] - a[severity];
  }
  return 0;
}
