// 保留中のシェル許可要求の一覧を扱う純粋な関数。import 無し（Node 単体でテストできる）。
//
// 許可要求の id は一意なので、解決済みの id は「墓石」として覚えておき、どの経路から来た一覧も
// 墓石を通してから反映する。遅れて返ってきた refresh() が解決済みの要求を復活させない。

export interface PendingShellPermission {
  id: string;
  command: string;
  cwd?: string;
}

export const MAX_TOMBSTONES = 200;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

/** 1 件の権限要求がシェルコマンドなら取り出す。形が想定と違えば null。 */
export function toShellPermission(item: unknown): PendingShellPermission | null {
  const req = asRecord(item);
  if (!req || typeof req.id !== "string") return null;
  const detail = asRecord(req.detail);
  const input = asRecord(req.input);
  let command: string | null = null;
  let cwd: string | undefined;
  if (detail) {
    if (detail.type === "shell" && typeof detail.command === "string") {
      command = detail.command;
      if (typeof detail.cwd === "string") cwd = detail.cwd;
    }
  } else if (input && typeof input.command === "string") {
    command = input.command;
    if (typeof input.cwd === "string") cwd = input.cwd;
  }
  return command && command.trim() ? { id: req.id, command, cwd } : null;
}

export function extractShellPermissions(list: unknown): PendingShellPermission[] {
  if (!Array.isArray(list)) return [];
  const out: PendingShellPermission[] = [];
  for (const item of list) {
    const p = toShellPermission(item);
    if (p) out.push(p);
  }
  return out;
}

export function sameList(a: readonly PendingShellPermission[], b: readonly PendingShellPermission[]): boolean {
  return a.length === b.length && a.every((x, i) => x.id === b[i].id && x.command === b[i].command && x.cwd === b[i].cwd);
}

/** 墓石に追加する。上限を超えたら古いものから捨てる（Set は挿入順）。 */
export function addTombstone(resolved: Set<string>, id: string, cap = MAX_TOMBSTONES): void {
  resolved.delete(id);
  resolved.add(id);
  while (resolved.size > cap) {
    const oldest = resolved.values().next().value;
    if (oldest === undefined) break;
    resolved.delete(oldest);
  }
}

/** 一覧を丸ごと置き換える（墓石の id は除く）。変わらなければ prev をそのまま返す。 */
export function replaceList(
  prev: readonly PendingShellPermission[],
  incoming: readonly PendingShellPermission[],
  resolved: ReadonlySet<string>,
): readonly PendingShellPermission[] {
  const next = incoming.filter((p) => !resolved.has(p.id));
  return sameList(prev, next) ? prev : next;
}

export function addRequest(
  prev: readonly PendingShellPermission[],
  item: PendingShellPermission,
  resolved: ReadonlySet<string>,
): readonly PendingShellPermission[] {
  if (resolved.has(item.id) || prev.some((p) => p.id === item.id)) return prev;
  return [...prev, item];
}

export function removeRequest(prev: readonly PendingShellPermission[], id: string): readonly PendingShellPermission[] {
  return prev.some((p) => p.id === id) ? prev.filter((p) => p.id !== id) : prev;
}

export type EventAction =
  | { type: "requested"; item: PendingShellPermission }
  | { type: "resolved"; id: string }
  | { type: "refresh" }
  | { type: "ignore" };

const REFRESH_EVENTS = new Set([
  "turn_completed",
  "turn_failed",
  "turn_canceled",
  "subscription_restored",
  "replacement",
]);

/** タイムラインのイベント（`{ agentId, event, ... }`）を処理に変換する。想定外の形は ignore。 */
export function classifyEvent(raw: unknown): EventAction {
  const ev = asRecord(asRecord(raw)?.event);
  if (!ev || typeof ev.type !== "string") return { type: "ignore" };
  if (ev.type === "permission_requested") {
    const item = toShellPermission(ev.request);
    return item ? { type: "requested", item } : { type: "ignore" };
  }
  if (ev.type === "permission_resolved") {
    return typeof ev.requestId === "string" ? { type: "resolved", id: ev.requestId } : { type: "ignore" };
  }
  return REFRESH_EVENTS.has(ev.type) ? { type: "refresh" } : { type: "ignore" };
}
