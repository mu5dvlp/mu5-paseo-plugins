import {
  STATES,
  type ComposeProject,
  type Container,
  type ContainerState,
  type DockerImage,
  type DockerNetwork,
  type DockerVolume,
} from "../shared/docker";

/** 通信しない変換関数だけを置く。`docker` の出力 (1 行 1 JSON) を扱う。 */

const LABEL_PROJECT = "com.docker.compose.project";
const LABEL_SERVICE = "com.docker.compose.service";
const LABEL_WORKING_DIR = "com.docker.compose.project.working_dir";
const LABEL_CONFIG_FILES = "com.docker.compose.project.config_files";
const LABEL_NUMBER = "com.docker.compose.container-number";

/** `,` の直後が `key=` の形のときだけ区切る。値の中のカンマ (設定ファイルの列挙など) では切らない。 */
const LABEL_SPLIT = /,(?=[A-Za-z0-9][A-Za-z0-9_.\-/]*=)/;

/** docker ps の `Labels` (`k=v,k=v`) を解析する。 */
export function parseLabels(text: string | undefined): Map<string, string> {
  const labels = new Map<string, string>();
  if (!text) return labels;
  for (const part of text.split(LABEL_SPLIT)) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    labels.set(part.slice(0, eq), part.slice(eq + 1));
  }
  return labels;
}

/** 1 行 1 JSON の出力を読む。壊れた行は飛ばす。 */
export function parseJsonLines(text: string): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const value: unknown = JSON.parse(trimmed);
      if (value && typeof value === "object" && !Array.isArray(value)) rows.push(value as Record<string, unknown>);
    } catch {
      // 途中で切れた行などは無視する。
    }
  }
  return rows;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function toState(value: string): ContainerState {
  const state = value.toLowerCase();
  return (STATES as readonly string[]).includes(state) ? (state as ContainerState) : "dead";
}

export function parseContainer(row: Record<string, unknown>): Container | undefined {
  const id = str(row.ID).toLowerCase();
  if (!id) return undefined;
  const labels = parseLabels(str(row.Labels));
  const service = labels.get(LABEL_SERVICE);
  const number = Number.parseInt(labels.get(LABEL_NUMBER) ?? "", 10);
  return {
    id,
    shortId: id.slice(0, 12),
    // 複数のネットワークに繋がるコンテナでも Names は 1 つ。念のため先頭を使う。
    name: str(row.Names).split(",")[0] ?? "",
    image: str(row.Image),
    state: toState(str(row.State)),
    status: str(row.Status),
    ports: str(row.Ports),
    service: service || undefined,
    containerNumber: Number.isFinite(number) ? number : undefined,
    createdAt: str(row.CreatedAt),
  };
}

function splitFiles(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((file) => file.trim())
    .filter(Boolean);
}

function dirname(file: string): string | undefined {
  const index = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  return index > 0 ? file.slice(0, index) : undefined;
}

function compareContainers(a: Container, b: Container): number {
  return (
    (a.service ?? a.name).localeCompare(b.service ?? b.name) ||
    (a.containerNumber ?? 0) - (b.containerNumber ?? 0) ||
    a.name.localeCompare(b.name)
  );
}

export interface ComposeLsEntry {
  name: string;
  configFiles: string[];
}

/** `docker compose ls -a --format json` (JSON 配列)。壊れていれば空。 */
export function parseComposeLs(text: string): ComposeLsEntry[] {
  try {
    const value: unknown = JSON.parse(text.trim() || "[]");
    if (!Array.isArray(value)) return [];
    const entries: ComposeLsEntry[] = [];
    for (const item of value) {
      const name = str((item as { Name?: unknown } | null)?.Name);
      if (name) entries.push({ name, configFiles: splitFiles(str((item as { ConfigFiles?: unknown }).ConfigFiles)) });
    }
    return entries;
  } catch {
    return [];
  }
}

export interface Grouped {
  projects: ComposeProject[];
  standalone: Container[];
}

/**
 * docker ps の出力を compose プロジェクトごとにまとめる。
 * `composeLs` にだけあるプロジェクト (停止中でコンテナが無い) はコンテナ 0 で加える。
 */
export function groupContainers(psRows: Record<string, unknown>[], composeLs: ComposeLsEntry[] = []): Grouped {
  const projects = new Map<string, ComposeProject>();
  const standalone: Container[] = [];

  for (const row of psRows) {
    const container = parseContainer(row);
    if (!container) continue;
    const labels = parseLabels(str(row.Labels));
    const name = labels.get(LABEL_PROJECT);
    if (!name) {
      standalone.push(container);
      continue;
    }
    let project = projects.get(name);
    if (!project) {
      project = { name, configFiles: [], containers: [], running: 0, total: 0 };
      projects.set(name, project);
    }
    project.workingDir ??= labels.get(LABEL_WORKING_DIR) || undefined;
    if (project.configFiles.length === 0) project.configFiles = splitFiles(labels.get(LABEL_CONFIG_FILES));
    project.containers.push(container);
  }

  for (const entry of composeLs) {
    if (projects.has(entry.name)) continue;
    projects.set(entry.name, {
      name: entry.name,
      workingDir: entry.configFiles[0] ? dirname(entry.configFiles[0]) : undefined,
      configFiles: entry.configFiles,
      containers: [],
      running: 0,
      total: 0,
    });
  }

  for (const project of projects.values()) {
    project.containers.sort(compareContainers);
    project.total = project.containers.length;
    project.running = project.containers.filter((c) => c.state === "running").length;
  }
  standalone.sort((a, b) => a.name.localeCompare(b.name));
  return { projects: [...projects.values()].sort((a, b) => a.name.localeCompare(b.name)), standalone };
}

export function parseImages(rows: Record<string, unknown>[]): DockerImage[] {
  return rows.map((row) => ({
    repository: str(row.Repository),
    tag: str(row.Tag),
    id: str(row.ID),
    size: str(row.Size),
    createdSince: str(row.CreatedSince),
  }));
}

export function parseVolumes(rows: Record<string, unknown>[]): DockerVolume[] {
  return rows.map((row) => ({
    name: str(row.Name),
    driver: str(row.Driver),
    scope: str(row.Scope),
    project: parseLabels(str(row.Labels)).get(LABEL_PROJECT) || undefined,
  }));
}

export function parseNetworks(rows: Record<string, unknown>[]): DockerNetwork[] {
  return rows.map((row) => ({
    id: str(row.ID),
    name: str(row.Name),
    driver: str(row.Driver),
    scope: str(row.Scope),
    project: parseLabels(str(row.Labels)).get(LABEL_PROJECT) || undefined,
  }));
}

/**
 * docker logs の stdout と stderr を、行頭のタイムスタンプで混ぜ合わせる。
 * 全行にタイムスタンプが無ければ stdout → stderr の順に連結する。
 */
export function mergeLogs(stdout: string, stderr: string): string {
  const lines = (text: string) => text.split("\n").filter((line) => line !== "");
  const out = lines(stdout);
  const err = lines(stderr);
  if (err.length === 0) return out.join("\n");
  if (out.length === 0) return err.join("\n");
  const stamp = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z? /;
  const all = [...out, ...err];
  if (!all.every((line) => stamp.test(line))) return all.join("\n");
  return all.sort((a, b) => (a.split(" ", 1)[0]! < b.split(" ", 1)[0]! ? -1 : a.split(" ", 1)[0]! > b.split(" ", 1)[0]! ? 1 : 0)).join("\n");
}
