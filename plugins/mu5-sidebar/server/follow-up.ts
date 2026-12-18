import type { PluginServerContext } from "@getpaseo/plugin/server";
import { importedMetadataKey, readTurn, turnMetadataKey } from "../shared/follow-up";

export function trackFollowUpTurns(server: PluginServerContext) {
  // The daemon delivers notification hooks asynchronously. Serialize writes for each agent.
  const writes = new Map<string, Promise<void>>();
  function serialize(agentId: string, write: () => Promise<void>): Promise<void> {
    const previous = writes.get(agentId) ?? Promise.resolve();
    const pending = previous.then(write, write);
    writes.set(agentId, pending);
    return pending.finally(() => {
      if (writes.get(agentId) === pending) writes.delete(agentId);
    });
  }

  server.addHook("agent.turn.before", async ({ agent, turnId }, { paseo }) => {
    if (agent.background || !agent.workspaceId || !turnId) return;
    await serialize(agent.id, async () => {
      await paseo.agents.ref(agent.id).setMetadata({
        [turnMetadataKey]: { turnId, pending: false },
        [importedMetadataKey]: null,
      });
    });
  });

  server.addHook("agent.turn.after", async ({ agent, turnId, outcome }, { paseo }) => {
    if (agent.background || !agent.workspaceId || !turnId) return;
    await serialize(agent.id, async () => {
      const handle = paseo.agents.ref(agent.id);
      const result = await handle.refresh();
      if (!result || result.agent.archivedAt) return;
      // Reject a terminal event from an earlier turn once a newer turn has started.
      const activeTurnId = result.agent.activeTurn?.turnId;
      if (activeTurnId && activeTurnId !== turnId) return;
      const saved = readTurn(result.agent.metadata?.[turnMetadataKey]);
      if (saved && saved.turnId !== turnId) {
        // Covers reloads and terminal events that arrive after a newer turn has finished.
        const page = await handle.timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true });
        if (!page.entries.some((entry) => entry.turnId === turnId)) return;
      }
      await handle.setMetadata({
        [turnMetadataKey]: { turnId, pending: outcome.kind !== "canceled" },
        [importedMetadataKey]: null,
      });
    });
  });
}
