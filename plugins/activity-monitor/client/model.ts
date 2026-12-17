import type { PluginPaseoApi } from "@getpaseo/plugin/client";
import type { ScheduleItem } from "../shared/schedules";

type AgentList = Awaited<ReturnType<PluginPaseoApi["agents"]["list"]>>;
type WorkspaceList = Awaited<ReturnType<PluginPaseoApi["workspaces"]["list"]>>;
export type AgentEntry = AgentList["entries"][number];
export type WorkspaceEntry = WorkspaceList["entries"][number];

/** 予定を「閉じると走らなくなるもの」として出す範囲。 */
export const SCHEDULE_HORIZON_MS = 6 * 60 * 60 * 1000;

export type AgentKind = "running" | "waiting" | "background";

export interface AgentRow {
  id: string;
  title: string;
  provider: string;
  model: string | null;
  status: string;
  /** 補助エージェント (一覧やタブに出ない)。 */
  isHelper: boolean;
  kind: AgentKind;
  /** 実行中になった時刻 (ISO)。分からなければ null。 */
  since: string | null;
  pendingPermissions: number;
  /** エージェントが残したシェルやモニターの数 (ハートビートを除く)。 */
  backgroundWork: number;
  heartbeats: number;
  workspaceId: string;
  workspaceName: string;
  projectKey: string;
  projectName: string;
}

export interface ScriptRow {
  key: string;
  scriptName: string;
  type: string;
  port: number | null;
  health: string | null;
  workspaceId: string;
  workspaceName: string;
  projectKey: string;
  projectName: string;
}

export interface Snapshot {
  agents: AgentRow[];
  scripts: ScriptRow[];
  /** セットアップスクリプトの実行中のワークスペース。 */
  setups: { workspaceId: string; workspaceName: string; projectName: string }[];
  /** 現在のホストの、停止中を含む稼働中ではないエージェントの数。 */
  idleAgents: number;
  fetchedAt: number;
}

/** エージェントを分類する。ブロックしない (idle で何も残していない) なら null。 */
export function classifyAgent(entry: AgentEntry, workspaces: ReadonlyMap<string, WorkspaceEntry>): AgentRow | null {
  const a = entry.agent;
  const pending = a.pendingPermissions.length;
  const bg = a.backgroundWork;
  const heartbeats = bg?.heartbeatCount ?? 0;
  const bgRunning = bg ? (bg.runningCount ?? Math.max(0, bg.count - heartbeats)) : 0;
  const running = a.status === "running" || a.status === "initializing";
  let kind: AgentKind;
  if (pending > 0) kind = "waiting";
  else if (running) kind = "running";
  else if (bgRunning > 0) kind = "background";
  else return null;
  const ws = a.workspaceId ? workspaces.get(a.workspaceId) : undefined;
  return {
    id: a.id,
    title: a.title?.trim() || a.id.slice(0, 8),
    provider: a.provider,
    model: a.model,
    status: a.status,
    isHelper: a.background === true,
    kind,
    since: a.activeTurn?.startedAt ?? a.updatedAt,
    pendingPermissions: pending,
    backgroundWork: bgRunning,
    heartbeats,
    workspaceId: a.workspaceId ?? a.cwd,
    workspaceName: ws?.name ?? entry.project.workspaceName ?? a.cwd,
    projectKey: entry.project.projectKey,
    projectName: entry.project.projectName,
  };
}

export function buildSnapshot(agents: readonly AgentEntry[], workspaces: readonly WorkspaceEntry[], fetchedAt: number): Snapshot {
  const byId = new Map<string, WorkspaceEntry>();
  for (const w of workspaces) byId.set(w.id, w);
  const rows: AgentRow[] = [];
  let idle = 0;
  for (const entry of agents) {
    const row = classifyAgent(entry, byId);
    if (row) rows.push(row);
    else if (entry.agent.status === "idle") idle += 1;
  }
  const scripts: ScriptRow[] = [];
  const setups: Snapshot["setups"] = [];
  for (const w of workspaces) {
    if (w.archivingAt) continue;
    for (const s of w.scripts) {
      if (s.lifecycle !== "running") continue;
      scripts.push({
        key: `${w.id}:${s.scriptName}`,
        scriptName: s.scriptName,
        type: s.type,
        port: s.port,
        health: s.health,
        workspaceId: w.id,
        workspaceName: w.name,
        projectKey: w.projectId,
        projectName: w.projectDisplayName,
      });
    }
    if (w.setupStatus === "running") setups.push({ workspaceId: w.id, workspaceName: w.name, projectName: w.projectDisplayName });
  }
  return { agents: rows, scripts, setups, idleAgents: idle, fetchedAt };
}

/** 閉じると止まるものの件数。待機中 (許可待ち) も止まる側に数える。 */
export function blockingCount(s: Snapshot): number {
  return s.agents.length + s.scripts.length + s.setups.length;
}

export interface Breakdown {
  running: number;
  waiting: number;
  background: number;
  scripts: number;
  setups: number;
}

export function breakdown(s: Snapshot): Breakdown {
  const count = (kind: AgentKind) => s.agents.filter((a) => a.kind === kind).length;
  return {
    running: count("running"),
    waiting: count("waiting"),
    background: count("background"),
    scripts: s.scripts.length,
    setups: s.setups.length,
  };
}

export function breakdownText(b: Breakdown): string {
  const parts: string[] = [];
  if (b.running) parts.push(`実行中のエージェント ${b.running}`);
  if (b.waiting) parts.push(`あなたの操作待ち ${b.waiting}`);
  if (b.background) parts.push(`バックグラウンド処理 ${b.background}`);
  if (b.scripts) parts.push(`スクリプト ${b.scripts}`);
  if (b.setups) parts.push(`セットアップ ${b.setups}`);
  return parts.join(" / ");
}

export interface Group<T> {
  key: string;
  title: string;
  workspaces: { key: string; title: string; items: T[] }[];
}

/** プロジェクト → ワークスペースの順にまとめる。 */
export function groupByProject<T extends { projectKey: string; projectName: string; workspaceId: string; workspaceName: string }>(
  items: readonly T[],
): Group<T>[] {
  const projects = new Map<string, Group<T>>();
  for (const item of items) {
    let project = projects.get(item.projectKey);
    if (!project) {
      project = { key: item.projectKey, title: item.projectName, workspaces: [] };
      projects.set(item.projectKey, project);
    }
    let ws = project.workspaces.find((w) => w.key === item.workspaceId);
    if (!ws) {
      ws = { key: item.workspaceId, title: item.workspaceName, items: [] };
      project.workspaces.push(ws);
    }
    ws.items.push(item);
  }
  return [...projects.values()].sort((a, b) => a.title.localeCompare(b.title));
}

/** `5 分` / `1 時間 20 分` / `2 日 3 時間`。 */
export function formatElapsed(fromIso: string | null, now: number): string {
  if (!fromIso) return "";
  const from = Date.parse(fromIso);
  if (Number.isNaN(from)) return "";
  const sec = Math.max(0, Math.floor((now - from) / 1000));
  if (sec < 60) return `${sec} 秒`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} 分`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return min % 60 ? `${hours} 時間 ${min % 60} 分` : `${hours} 時間`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} 日 ${hours % 24} 時間` : `${days} 日`;
}

/** 地域の時刻 `HH:MM`。翌日以降なら月日も付ける。 */
export function formatClock(iso: string, now: number): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hhmm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return new Date(now).toDateString() === d.toDateString() ? hhmm : `${d.getMonth() + 1}/${d.getDate()} ${hhmm}`;
}

/** 有効なスケジュールのうち、`horizonMs` 以内に走るもの (走る順)。 */
export function upcomingSchedules(schedules: readonly ScheduleItem[], now: number, horizonMs = SCHEDULE_HORIZON_MS): ScheduleItem[] {
  return schedules
    .filter((s) => s.status === "active" && s.nextRunAt !== null)
    .filter((s) => {
      const at = Date.parse(s.nextRunAt as string);
      return !Number.isNaN(at) && at - now <= horizonMs;
    })
    .sort((a, b) => Date.parse(a.nextRunAt as string) - Date.parse(b.nextRunAt as string));
}

export function activeScheduleCount(schedules: readonly ScheduleItem[]): number {
  return schedules.filter((s) => s.status === "active").length;
}

export type CategoryId = "running" | "background" | "waiting" | "scripts" | "terminals" | "schedules" | "idle";
