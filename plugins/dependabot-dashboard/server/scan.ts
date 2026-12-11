import {
  type DependabotAlert,
  type RepoAlerts,
  SEVERITIES,
  type Severity,
  type Snapshot,
  compareCounts,
  countAlerts,
} from "../shared/alerts";
import type { GhClient } from "./gh";
import { firstLine } from "./redact";

const REPOS_QUERY = `query($cursor:String){ viewer{ login repositories(first:100, after:$cursor, affiliations:[OWNER,COLLABORATOR,ORGANIZATION_MEMBER], ownerAffiliations:[OWNER,COLLABORATOR,ORGANIZATION_MEMBER]){ pageInfo{hasNextPage endCursor} nodes{ nameWithOwner name owner{login} url isPrivate isArchived viewerPermission hasVulnerabilityAlertsEnabled vulnerabilityAlerts(first:1, states:OPEN){ totalCount } } } } }`;

const ALERTS_QUERY = `query($owner:String!,$name:String!,$cursor:String){ repository(owner:$owner,name:$name){ vulnerabilityAlerts(first:100, after:$cursor, states:OPEN){ pageInfo{hasNextPage endCursor} nodes{ number createdAt dependencyScope dependencyRelationship vulnerableManifestPath vulnerableRequirements securityVulnerability{ severity vulnerableVersionRange package{name ecosystem} firstPatchedVersion{identifier} } securityAdvisory{ ghsaId summary identifiers{type value} } dependabotUpdate{ pullRequest{number url state} } } } } }`;

const CONCURRENCY = 4;
/** 無限ループ防止。100 件 x 200 ページ = 2 万件まで。 */
const MAX_PAGES = 200;

export interface ScanOptions {
  includeArchived: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: { done: number; total: number }) => void;
}

export interface RepoInfo {
  nameWithOwner: string;
  owner: string;
  name: string;
  url: string;
  isPrivate: boolean;
  isArchived: boolean;
}

export type RepoClass =
  | { kind: "fetch" }
  | { kind: "disabled" }
  | { kind: "noAccess" }
  | { kind: "clean" }
  | { kind: "archived" };

export interface RepoNode {
  info: RepoInfo;
  class: RepoClass;
}

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Obj) : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** リポジトリ一覧のノード 1 件を読んで分類する。壊れたノードは undefined。 */
export function classifyRepo(raw: unknown, includeArchived: boolean): RepoNode | undefined {
  const node = obj(raw);
  if (!node) return undefined;
  const nameWithOwner = str(node.nameWithOwner);
  const name = str(node.name);
  const owner = str(obj(node.owner)?.login);
  if (!nameWithOwner || !name || !owner) return undefined;
  const info: RepoInfo = {
    nameWithOwner,
    owner,
    name,
    url: str(node.url) ?? `https://github.com/${nameWithOwner}`,
    isPrivate: node.isPrivate === true,
    isArchived: node.isArchived === true,
  };
  if (info.isArchived && !includeArchived) return { info, class: { kind: "archived" } };

  const alerts = obj(node.vulnerabilityAlerts);
  const total = alerts && typeof alerts.totalCount === "number" ? alerts.totalCount : undefined;
  if (total !== undefined && total > 0) return { info, class: { kind: "fetch" } };
  if (node.hasVulnerabilityAlertsEnabled === false) return { info, class: { kind: "disabled" } };
  // 読み取り権限だけだと GraphQL はエラーにせず 0 件を返す。0 件扱いにしない。
  const permission = node.viewerPermission;
  const canRead = permission === "ADMIN" || permission === "MAINTAIN" || permission === "WRITE";
  if (!canRead || total === undefined) return { info, class: { kind: "noAccess" } };
  return { info, class: { kind: "clean" } };
}

function severityOf(value: unknown): Severity {
  const lower = typeof value === "string" ? value.toLowerCase() : "";
  return (SEVERITIES as readonly string[]).includes(lower) ? (lower as Severity) : "low";
}

/** アラートのノード 1 件を読む。番号が無いなど使えないものは undefined。 */
export function toAlert(raw: unknown, repoUrl: string): DependabotAlert | undefined {
  const node = obj(raw);
  if (!node || typeof node.number !== "number") return undefined;
  const vuln = obj(node.securityVulnerability);
  const advisory = obj(node.securityAdvisory);
  const pkg = obj(vuln?.package);
  const identifiers = Array.isArray(advisory?.identifiers) ? advisory.identifiers : [];
  const cve = identifiers
    .map(obj)
    .find((id) => id?.type === "CVE" && typeof id.value === "string");

  const scope =
    node.dependencyScope === "RUNTIME"
      ? "runtime"
      : node.dependencyScope === "DEVELOPMENT"
        ? "development"
        : undefined;
  const relationship =
    node.dependencyRelationship === "DIRECT"
      ? "direct"
      : node.dependencyRelationship === "TRANSITIVE"
        ? "transitive"
        : undefined;

  const pr = obj(obj(node.dependabotUpdate)?.pullRequest);
  const pullRequest =
    pr && pr.state === "OPEN" && typeof pr.number === "number" && str(pr.url)
      ? { number: pr.number, url: pr.url as string }
      : undefined;

  return {
    number: node.number,
    url: `${repoUrl}/security/dependabot/${node.number}`,
    severity: severityOf(vuln?.severity),
    packageName: str(pkg?.name) ?? "(不明)",
    ecosystem: (str(pkg?.ecosystem) ?? "").toLowerCase(),
    summary: str(advisory?.summary) ?? "",
    ghsaId: str(advisory?.ghsaId) ?? "",
    cveId: cve ? (cve.value as string) : undefined,
    manifestPath: str(node.vulnerableManifestPath) ?? "",
    requirements: str(node.vulnerableRequirements),
    vulnerableRange: str(vuln?.vulnerableVersionRange) ?? "",
    patchedVersion: str(obj(vuln?.firstPatchedVersion)?.identifier),
    scope,
    relationship,
    createdAt: str(node.createdAt) ?? "",
    pullRequest,
  };
}

export function compareAlerts(a: DependabotAlert, b: DependabotAlert): number {
  return (
    SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
    a.packageName.localeCompare(b.packageName) ||
    a.number - b.number
  );
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error("中止しました。");
}

/** リポジトリ一覧を最後のページまで取る。 */
async function listRepos(
  gh: GhClient,
  includeArchived: boolean,
  warnings: Set<string>,
  signal?: AbortSignal,
): Promise<{ login: string; nodes: RepoNode[] }> {
  let login = "";
  const nodes: RepoNode[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    throwIfAborted(signal);
    const { data, errors } = await gh.graphql(REPOS_QUERY, cursor ? { cursor } : {}, signal);
    for (const message of errors) warnings.add(message);
    const viewer = obj(obj(data)?.viewer);
    const repos = obj(viewer?.repositories);
    if (!viewer || !repos) throw new Error("リポジトリ一覧を取得できませんでした。");
    login = str(viewer.login) ?? login;
    for (const raw of Array.isArray(repos.nodes) ? repos.nodes : []) {
      const node = classifyRepo(raw, includeArchived);
      if (node) nodes.push(node);
    }
    const pageInfo = obj(repos.pageInfo);
    const next = str(pageInfo?.endCursor);
    if (pageInfo?.hasNextPage !== true || !next) return { login, nodes };
    cursor = next;
  }
  throw new Error("リポジトリ一覧のページ数が多すぎます。");
}

/** 1 リポジトリの未対応アラートを最後のページまで取る。 */
async function fetchAlerts(
  gh: GhClient,
  info: RepoInfo,
  signal: AbortSignal | undefined,
  warnings: Set<string>,
): Promise<DependabotAlert[]> {
  const alerts: DependabotAlert[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    throwIfAborted(signal);
    const variables: Record<string, string> = { owner: info.owner, name: info.name };
    if (cursor) variables.cursor = cursor;
    const { data, errors } = await gh.graphql(ALERTS_QUERY, variables, signal);
    const connection = obj(obj(obj(data)?.repository)?.vulnerabilityAlerts);
    if (!connection) throw new Error(errors[0] ?? "アラートを取得できませんでした。");
    // 部分成功: 一部のアラートが欠けている可能性があるので警告に残す。
    for (const message of errors) warnings.add(`${info.nameWithOwner}: ${message}`);
    for (const raw of Array.isArray(connection.nodes) ? connection.nodes : []) {
      const alert = toAlert(raw, info.url);
      if (alert) alerts.push(alert);
    }
    const pageInfo = obj(connection.pageInfo);
    const next = str(pageInfo?.endCursor);
    if (pageInfo?.hasNextPage !== true || !next) return alerts;
    cursor = next;
  }
  throw new Error("アラートのページ数が多すぎます。");
}

/** `gh` のアクティブアカウントから見える全リポジトリの未対応アラートを集める。 */
export async function scanAlerts(gh: GhClient, options: ScanOptions): Promise<Snapshot> {
  const { signal, onProgress } = options;
  const warnings = new Set<string>();
  const { login, nodes } = await listRepos(gh, options.includeArchived, warnings, signal);

  const targets = nodes.filter((n) => n.class.kind === "fetch");
  const disabled = nodes.filter((n) => n.class.kind === "disabled").map((n) => n.info.nameWithOwner);
  const noAccess = nodes.filter((n) => n.class.kind === "noAccess").map((n) => n.info.nameWithOwner);
  let cleanCount = nodes.filter((n) => n.class.kind === "clean").length;

  const repos: RepoAlerts[] = [];
  let done = 0;
  let next = 0;
  onProgress?.({ done, total: targets.length });

  async function worker(): Promise<void> {
    while (next < targets.length) {
      throwIfAborted(signal);
      const { info } = targets[next++];
      try {
        const alerts = (await fetchAlerts(gh, info, signal, warnings)).sort(compareAlerts);
        if (alerts.length === 0) cleanCount += 1;
        else repos.push({ ...info, counts: countAlerts(alerts), alerts });
      } catch (error) {
        throwIfAborted(signal);
        const reason = firstLine(error instanceof Error ? error.message : String(error));
        warnings.add(`${info.nameWithOwner}: ${reason}`);
      }
      onProgress?.({ done: ++done, total: targets.length });
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker));
  throwIfAborted(signal);

  repos.sort(
    (a, b) => compareCounts(a.counts, b.counts) || a.nameWithOwner.localeCompare(b.nameWithOwner),
  );
  return {
    fetchedAt: new Date().toISOString(),
    login,
    repos,
    cleanCount,
    disabled: disabled.sort(),
    noAccess: noAccess.sort(),
    warnings: [...warnings],
  };
}
