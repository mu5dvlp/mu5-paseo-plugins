import { useAgent, useAgents, type WorkspaceRef } from "@getpaseo/plugin/client";

/** Title of the workspace's first chat, shown as its name while Paseo has none. Display only. */
export function useChatTitle(reference: WorkspaceRef): string | null {
  const [first] = useAgents({
    hosts: [reference.hostId],
    where: (agent) =>
      agent.workspace.key === reference.key &&
      !agent.background &&
      agent.parentAgent === null &&
      !!agent.title?.trim(),
    orderBy: "createdAt",
  });
  // An unknown id yields null.
  const title = useAgent(first ?? "", (agent) => agent.title);
  return title?.trim() || null;
}
