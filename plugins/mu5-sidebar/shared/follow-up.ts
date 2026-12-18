import type { PluginAgentSnapshot } from "@getpaseo/plugin";

export const turnMetadataKey = "active-sessions.turn";
export const doneMetadataKey = "active-sessions.done";
export const importedMetadataKey = "active-sessions.imported";

export type FollowUpTurn = { turnId: string; pending: boolean };
type AgentState = Pick<PluginAgentSnapshot, "status" | "backgroundWork" | "requiresAttention" | "attentionReason" | "metadata">;

export function readTurn(value: unknown): FollowUpTurn | null {
  if (typeof value !== "object" || value === null) return null;
  if (!("turnId" in value) || !("pending" in value)) return null;
  return typeof value.turnId === "string" && typeof value.pending === "boolean"
    ? { turnId: value.turnId, pending: value.pending }
    : null;
}

export function currentTurnKey(metadata: AgentState["metadata"]): string {
  return readTurn(metadata[turnMetadataKey])?.turnId ?? "existing";
}

export function needsImport(agent: AgentState): boolean {
  return agent.requiresAttention &&
    (agent.attentionReason === "finished" || agent.attentionReason === "error") &&
    !readTurn(agent.metadata[turnMetadataKey]) &&
    agent.metadata[importedMetadataKey] !== true &&
    agent.metadata[doneMetadataKey] !== currentTurnKey(agent.metadata);
}

export type FollowUpStatus = "permission" | "running" | "waiting" | "unread" | "error" | "draft" | "reply";

export function followUpStatus(agent: AgentState, hasDraft: boolean): FollowUpStatus | null {
  if (agent.requiresAttention && agent.attentionReason === "permission") return "permission";
  if (agent.status === "running" || agent.status === "initializing") return "running";
  if (agent.backgroundWork.count > 0) return "waiting";
  if (agent.metadata[doneMetadataKey] === currentTurnKey(agent.metadata)) return null;
  if (agent.requiresAttention && agent.attentionReason === "error") return "error";
  if (agent.requiresAttention && agent.attentionReason === "finished") return "unread";
  if (hasDraft) return "draft";
  const turn = readTurn(agent.metadata[turnMetadataKey]);
  if (turn?.pending ?? agent.metadata[importedMetadataKey] === true) {
    return "reply";
  }
  return null;
}
