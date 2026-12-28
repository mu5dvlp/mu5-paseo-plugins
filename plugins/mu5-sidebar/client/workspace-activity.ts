import { useAgents, useWorkspaces } from "@getpaseo/plugin/client";
import { useMemo } from "react";

/** Workspace keys with live work. A key can be in both sets; `running` wins at display time. */
export interface WorkspaceActivity {
  /** One of the workspace's own agents is running. */
  running: ReadonlySet<string>;
  /** Only background work or subagents (in the workspace or below it) are what is going on. */
  waiting: ReadonlySet<string>;
}

export interface ActivityInput {
  workspaceOfAgent: ReadonlyMap<string, string>;
  parentOfAgent: ReadonlyMap<string, string>;
  parentOfWorkspace: ReadonlyMap<string, string>;
  /** Keys of running or initializing agents. */
  runningAgents: readonly string[];
  /** Keys of agents with live background work. */
  backgroundAgents: readonly string[];
}

/** Keys above `key`, nearest first, without `key` itself; stops at a cycle. */
function ancestors(key: string, parentOf: ReadonlyMap<string, string>): string[] {
  const visited = new Set([key]);
  const found: string[] = [];
  for (let next = parentOf.get(key); next !== undefined && !visited.has(next); next = parentOf.get(next)) {
    visited.add(next);
    found.push(next);
  }
  return found;
}

export function computeWorkspaceActivity({
  workspaceOfAgent,
  parentOfAgent,
  parentOfWorkspace,
  runningAgents,
  backgroundAgents,
}: ActivityInput): WorkspaceActivity {
  const running = new Set<string>();
  const waiting = new Set<string>();

  for (const agent of runningAgents) {
    const workspace = workspaceOfAgent.get(agent);
    if (workspace === undefined) continue;
    const parent = parentOfAgent.get(agent);
    const subagent = parent !== undefined && workspaceOfAgent.get(parent) === workspace;
    (subagent ? waiting : running).add(workspace);
  }
  for (const agent of backgroundAgents) {
    const workspace = workspaceOfAgent.get(agent);
    if (workspace !== undefined) waiting.add(workspace);
  }

  // Everything above a busy agent is waiting on it, by agent parentage and then by workspace parentage.
  const touched = new Set<string>();
  for (const agent of new Set([...runningAgents, ...backgroundAgents])) {
    const own = workspaceOfAgent.get(agent);
    if (own !== undefined) touched.add(own);
    for (const ancestor of ancestors(agent, parentOfAgent)) {
      const workspace = workspaceOfAgent.get(ancestor);
      if (workspace === undefined) continue;
      touched.add(workspace);
      // A subagent in the same workspace was already classified above.
      if (workspace !== own) waiting.add(workspace);
    }
  }
  for (const workspace of touched) {
    for (const ancestor of ancestors(workspace, parentOfWorkspace)) waiting.add(ancestor);
  }

  return { running, waiting };
}

/** Item key → group key, for queries grouped by the key each item points to. */
function keyMap(groups: readonly { key: string; items: readonly { key: string }[] }[]): Map<string, string> {
  return new Map(groups.flatMap((group) => group.items.map((item) => [item.key, group.key] as const)));
}

/** Which workspaces have work going on, including in subagents and child workspaces. Call once per view. */
export function useWaitingWorkspaces(): WorkspaceActivity {
  const agentsByWorkspace = useAgents({ groupBy: (agent) => agent.workspace.key });
  const agentsByParent = useAgents({
    where: (agent) => !!agent.parentAgent,
    groupBy: (agent) => agent.parentAgent?.key ?? "",
  });
  // Independent of how child workspaces are listed (tree, hidden, flat) and of project or pinning.
  const workspacesByParent = useWorkspaces({
    where: (workspace) => !!workspace.parentWorkspace,
    groupBy: (workspace) => workspace.parentWorkspace?.key ?? "",
  });
  const runningAgents = useAgents({
    where: (agent) => !agent.background && (agent.status === "running" || agent.status === "initializing"),
  });
  const backgroundAgents = useAgents({
    where: (agent) => !agent.background && agent.backgroundWork.count > 0,
  });
  return useMemo(
    () =>
      computeWorkspaceActivity({
        workspaceOfAgent: keyMap(agentsByWorkspace),
        parentOfAgent: keyMap(agentsByParent),
        parentOfWorkspace: keyMap(workspacesByParent),
        runningAgents: runningAgents.map((agent) => agent.key),
        backgroundAgents: backgroundAgents.map((agent) => agent.key),
      }),
    [agentsByWorkspace, agentsByParent, workspacesByParent, runningAgents, backgroundAgents],
  );
}
