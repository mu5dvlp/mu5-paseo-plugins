import type { ComposeProject, Container, DockerOverview } from "../shared/docker";

/** 通信しない純粋関数だけを置く。 */

export type Row =
  | {
      kind: "group";
      key: string;
      /** 単体コンテナのグループなら無い。 */
      project?: ComposeProject;
      title: string;
      running: number;
      total: number;
      workingDir?: string;
      open: boolean;
      /** 現在のワークスペースのプロジェクト。 */
      highlight: boolean;
    }
  | { kind: "container"; key: string; container: Container; projectName?: string }
  | { kind: "empty"; key: string };

export const STANDALONE_KEY = "standalone";

function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "");
}

/** 2 つのディレクトリが同じ、または一方がもう一方を含む。 */
export function pathsRelated(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const x = normalizePath(a);
  const y = normalizePath(b);
  if (!x || !y) return false;
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
}

export function parseQuery(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

function matches(terms: readonly string[], haystack: string): boolean {
  const text = haystack.toLowerCase();
  return terms.every((term) => text.includes(term));
}

function containerText(container: Container, projectName?: string): string {
  return [projectName, container.service, container.name, container.image, container.status, container.state, container.ports, container.shortId]
    .filter(Boolean)
    .join(" ");
}

export interface BuildOptions {
  query: string;
  /** ワークスペースのディレクトリ (複数可)。compose の working_dir と一致 / 包含するものを強調する。 */
  workspaceDirs: readonly string[];
  overrides: ReadonlyMap<string, boolean>;
}

/** 概要を、FlatList に渡す平らな行に変換する。 */
export function buildRows(overview: DockerOverview, options: BuildOptions): Row[] {
  const terms = parseQuery(options.query);
  const filtering = terms.length > 0;
  const entries: { row: Extract<Row, { kind: "group" }>; children: Row[] }[] = [];

  for (const project of overview.projects) {
    const highlight = options.workspaceDirs.some((dir) => pathsRelated(dir, project.workingDir));
    const nameMatch = filtering && matches(terms, `${project.name} ${project.workingDir ?? ""}`);
    const containers = filtering && !nameMatch
      ? project.containers.filter((c) => matches(terms, containerText(c, project.name)))
      : project.containers;
    if (filtering && !nameMatch && containers.length === 0) continue;
    const key = `project:${project.name}`;
    const defaultOpen = highlight || project.running > 0;
    entries.push({
      row: {
        kind: "group",
        key,
        project,
        title: project.name,
        running: project.running,
        total: project.total,
        workingDir: project.workingDir,
        open: filtering ? true : (options.overrides.get(key) ?? defaultOpen),
        highlight,
      },
      children: containers.map((container) => ({
        kind: "container" as const,
        key: container.id,
        container,
        projectName: project.name,
      })),
    });
  }

  // このワークスペース → 実行中のあるもの → 名前順。
  entries.sort(
    (a, b) =>
      Number(b.row.highlight) - Number(a.row.highlight) ||
      Number(b.row.running > 0) - Number(a.row.running > 0) ||
      a.row.title.localeCompare(b.row.title),
  );

  const rows: Row[] = [];
  for (const { row, children } of entries) {
    rows.push(row);
    if (!row.open) continue;
    if (children.length === 0) rows.push({ kind: "empty", key: `${row.key}:empty` });
    else rows.push(...children);
  }

  const standalone = filtering
    ? overview.standalone.filter((c) => matches(terms, containerText(c)))
    : overview.standalone;
  if (standalone.length > 0) {
    const open = filtering ? true : (options.overrides.get(STANDALONE_KEY) ?? true);
    rows.push({
      kind: "group",
      key: STANDALONE_KEY,
      title: "単体コンテナ",
      running: standalone.filter((c) => c.state === "running").length,
      total: standalone.length,
      open,
      highlight: false,
    });
    if (open) rows.push(...standalone.map((container) => ({ kind: "container" as const, key: container.id, container })));
  }
  return rows;
}

/** サイドバーの件数。実行中のコンテナ数。 */
export function runningCount(overview: DockerOverview): number {
  return (
    overview.projects.reduce((sum, project) => sum + project.running, 0) +
    overview.standalone.filter((c) => c.state === "running").length
  );
}

export interface ResourceItem {
  key: string;
  title: string;
  subtitle: string;
}

export function filterResources(items: readonly ResourceItem[], query: string): ResourceItem[] {
  const terms = parseQuery(query);
  if (terms.length === 0) return [...items];
  return items.filter((item) => matches(terms, `${item.title} ${item.subtitle}`));
}
