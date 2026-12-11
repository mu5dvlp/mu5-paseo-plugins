// 絞り込み・並べ替え・表示用の整形。副作用のない純粋関数だけを置く。
import {
  compareCounts,
  countAlerts,
  type DependabotAlert,
  type RepoAlerts,
  type Severity,
  type SeverityCounts,
} from "../shared/alerts";

export interface Filters {
  query: string;
  /** 空なら絞り込まない。 */
  severities: readonly Severity[];
  /** 空なら絞り込まない。 */
  owners: readonly string[];
  fixable: boolean;
  withPr: boolean;
  excludeDev: boolean;
}

export const EMPTY_FILTERS: Filters = {
  query: "",
  severities: [],
  owners: [],
  fixable: false,
  withPr: false,
  excludeDev: false,
};

export interface FilteredRepo {
  repo: RepoAlerts;
  alerts: DependabotAlert[];
  counts: SeverityCounts;
}

export type FlatRow =
  | { kind: "repo"; key: string; item: FilteredRepo; open: boolean }
  | { kind: "alert"; key: string; repo: RepoAlerts; alert: DependabotAlert };

export function parseQuery(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

export function isFiltering(filters: Filters): boolean {
  return (
    parseQuery(filters.query).length > 0 ||
    filters.severities.length > 0 ||
    filters.owners.length > 0 ||
    filters.fixable ||
    filters.withPr ||
    filters.excludeDev
  );
}

function haystack(repo: RepoAlerts, alert: DependabotAlert): string {
  return [
    alert.packageName,
    repo.nameWithOwner,
    alert.summary,
    alert.ghsaId,
    alert.cveId ?? "",
    alert.manifestPath,
  ]
    .join("\n")
    .toLowerCase();
}

/** `skip` で指定した絞り込みだけを無視する (タイルや所有者チップの件数用)。 */
export type SkipFilter = "severity" | "owner";

export function filterRepos(
  repos: readonly RepoAlerts[],
  filters: Filters,
  skip?: SkipFilter,
): FilteredRepo[] {
  const tokens = parseQuery(filters.query);
  const result: FilteredRepo[] = [];
  for (const repo of repos) {
    if (skip !== "owner" && filters.owners.length > 0 && !filters.owners.includes(repo.owner)) continue;
    const alerts = repo.alerts.filter((alert) => {
      if (skip !== "severity" && filters.severities.length > 0 && !filters.severities.includes(alert.severity)) {
        return false;
      }
      if (filters.fixable && !alert.patchedVersion) return false;
      if (filters.withPr && !alert.pullRequest) return false;
      if (filters.excludeDev && alert.scope === "development") return false;
      if (tokens.length > 0) {
        const text = haystack(repo, alert);
        if (!tokens.every((token) => text.includes(token))) return false;
      }
      return true;
    });
    if (alerts.length === 0) continue;
    // alerts はサーバーが並べ替え済みで、filter は順序を保つ。
    result.push({ repo, alerts, counts: countAlerts(alerts) });
  }
  return result.sort(
    (a, b) => compareCounts(a.counts, b.counts) || a.repo.nameWithOwner.localeCompare(b.repo.nameWithOwner),
  );
}

/** 深刻度タイルの件数。深刻度以外の絞り込みを反映する。 */
export function severityTileCounts(repos: readonly RepoAlerts[], filters: Filters): SeverityCounts {
  return countAlerts(filterRepos(repos, filters, "severity").flatMap((r) => r.alerts));
}

export interface OwnerCount {
  owner: string;
  count: number;
}

/** 所有者チップ。件数は所有者以外の絞り込みを反映し、多い順に並べる。 */
export function ownerCounts(repos: readonly RepoAlerts[], filters: Filters): OwnerCount[] {
  const counts = new Map<string, number>();
  for (const repo of repos) counts.set(repo.owner, counts.get(repo.owner) ?? 0);
  for (const item of filterRepos(repos, filters, "owner")) {
    counts.set(item.repo.owner, (counts.get(item.repo.owner) ?? 0) + item.alerts.length);
  }
  return [...counts]
    .map(([owner, count]) => ({ owner, count }))
    .sort((a, b) => b.count - a.count || a.owner.localeCompare(b.owner));
}

/** 手で開閉した状態 (overrides) を優先し、無ければ既定の開閉を使う。 */
export function defaultOpen(filters: Filters, visibleRepoCount: number): boolean {
  return parseQuery(filters.query).length > 0 || visibleRepoCount === 1;
}

export function buildRows(
  filtered: readonly FilteredRepo[],
  overrides: ReadonlyMap<string, boolean>,
  autoOpen: boolean,
): FlatRow[] {
  const rows: FlatRow[] = [];
  for (const item of filtered) {
    const open = overrides.get(item.repo.nameWithOwner) ?? autoOpen;
    rows.push({ kind: "repo", key: `r:${item.repo.nameWithOwner}`, item, open });
    if (!open) continue;
    for (const alert of item.alerts) {
      rows.push({ kind: "alert", key: `a:${item.repo.nameWithOwner}#${alert.number}`, repo: item.repo, alert });
    }
  }
  return rows;
}

/** サイドバーの件数表示。 */
export function formatBadgeCount(count: number): string {
  return count > 999 ? "999+" : String(count);
}

/** "3 分前" のような相対表記。未来や不正な日時は「たった今」扱い。 */
export function formatRelative(iso: string, now: number): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return "";
  const seconds = Math.max(0, Math.floor((now - time) / 1000));
  if (seconds < 60) return "たった今";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 時間前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 日前`;
  if (days < 365) return `${Math.floor(days / 30)} か月前`;
  return `${Math.floor(days / 365)} 年前`;
}

export function isHttpsUrl(url: string): boolean {
  return url.startsWith("https://");
}
