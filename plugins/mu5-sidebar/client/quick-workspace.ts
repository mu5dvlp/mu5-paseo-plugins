import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getPaseoClient,
  usePaseo,
  useAgents,
  useWorkspaces,
  type PluginSidebarViewProps,
  type ProjectRef,
} from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { errorMessage } from "./errors";

/**
 * Agent config accepted by `agents.create`. Derived from the plugin SDK instead of importing
 * `@getpaseo/client`, which Paseo cannot resolve when it builds a Git install (no node_modules there).
 */
type PaseoAgentConfig = Parameters<ReturnType<typeof getPaseoClient>["agents"]["create"]>[0]["config"];

/** How long to wait for the new agent to show up in client state before opening the workspace instead. */
const REF_TIMEOUT_MS = 5000;
/** Label Paseo puts on agents spawned by another agent (@getpaseo/protocol/agent-labels). */
const PARENT_AGENT_LABEL = "paseo.parent-agent-id";

interface Pending {
  hostId: string;
  workspaceId: string;
  agentId: string | null;
  /** The agent is missing or failed; open the workspace as soon as its ref is known. */
  fallback: boolean;
}

const NONE = () => false;

/** Config of the newest agent the user started themselves, or null when there is none. */
async function inheritedConfig(hostId: string): Promise<PaseoAgentConfig | null> {
  const { entries } = await getPaseoClient(hostId).agents.list({
    filter: { includeArchived: true },
    sort: [{ key: "created_at", direction: "desc" }],
    page: { limit: 50 },
  });
  // Subagents carry a parent label; the server's parentAgentId is derived from it.
  const agent = entries
    .map((entry) => entry.agent)
    .find((item) => !item.background && !item.labels?.[PARENT_AGENT_LABEL]?.trim() && item.model);
  if (!agent?.model) return null;
  const config: PaseoAgentConfig = { provider: `${agent.provider}/${agent.model}` };
  if (agent.currentModeId) config.modeId = agent.currentModeId;
  if (agent.thinkingOptionId) config.thinkingOptionId = agent.thinkingOptionId;
  return config;
}

/**
 * Creates a workspace in the project directory with an idle agent (chat tab) and a terminal, then opens it.
 * The agent is opened rather than the workspace so the chat tab ends up first and in front.
 */
export function useQuickWorkspace(reference: ProjectRef, navigation: PluginSidebarViewProps["navigation"]) {
  const paseo = usePaseo();
  const toast = useToast();
  const [pending, setPending] = useState<Pending | null>(null);
  const [starting, setStarting] = useState(false);
  const busy = useRef(false);
  const mounted = useRef(true);
  const opened = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const finish = useCallback(() => {
    clearTimer();
    busy.current = false;
    if (!mounted.current) return;
    setPending(null);
    setStarting(false);
  }, [clearTimer]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimer();
    };
  }, [clearTimer]);

  const agentQuery = useMemo(
    () => ({
      where:
        pending?.agentId && !pending.fallback
          ? (item: { id: string; hostId: string }) => item.id === pending.agentId && item.hostId === pending.hostId
          : NONE,
    }),
    [pending?.agentId, pending?.fallback, pending?.hostId],
  );
  const workspaceQuery = useMemo(
    () => ({
      where: pending?.fallback
        ? (item: { id: string; hostId: string }) => item.id === pending.workspaceId && item.hostId === pending.hostId
        : NONE,
    }),
    [pending?.fallback, pending?.workspaceId, pending?.hostId],
  );
  const agentRefs = useAgents(agentQuery);
  const workspaceRefs = useWorkspaces(workspaceQuery);

  const agentRef = agentRefs[0];
  useEffect(() => {
    if (!agentRef || opened.current) return;
    opened.current = true;
    navigation.openAgent(agentRef);
    finish();
  }, [agentRef, navigation, finish]);

  const workspaceRef = workspaceRefs[0];
  useEffect(() => {
    if (!workspaceRef || opened.current) return;
    opened.current = true;
    navigation.openWorkspace(workspaceRef);
    finish();
  }, [workspaceRef, navigation, finish]);

  // Without this the spinner would stay forever when the workspace ref never appears.
  const fallback = pending?.fallback ?? false;
  useEffect(() => {
    if (!fallback) return;
    clearTimer();
    timer.current = setTimeout(finish, REF_TIMEOUT_MS);
    return clearTimer;
  }, [fallback, clearTimer, finish]);

  const create = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    opened.current = false;
    setStarting(true);
    void (async () => {
      try {
        const config = await inheritedConfig(reference.hostId);
        if (!config) {
          navigation.openProject(reference);
          finish();
          return;
        }
        const workspace = await paseo.projects.ref(reference).createWorkspace();
        void workspace.terminals.create().catch((error: unknown) => {
          toast.error(`Could not start a terminal: ${errorMessage(error)}`);
        });
        let agentId: string | null = null;
        try {
          agentId = (await workspace.agents.create({ config })).id;
        } catch (error) {
          toast.error(`Could not start an agent: ${errorMessage(error)}`);
        }
        if (!mounted.current) return finish();
        setPending({ hostId: reference.hostId, workspaceId: workspace.id, agentId, fallback: agentId === null });
        if (agentId !== null) {
          timer.current = setTimeout(() => {
            setPending((current) => (current ? { ...current, fallback: true } : current));
          }, REF_TIMEOUT_MS);
        }
      } catch (error) {
        toast.error(`Could not create a workspace: ${errorMessage(error)}`);
        finish();
      }
    })();
  }, [reference, navigation, paseo, toast, finish]);

  return { create, creating: starting || pending !== null };
}
