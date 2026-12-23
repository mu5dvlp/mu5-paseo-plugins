import { useAgent, usePaseo } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  addRequest,
  addTombstone,
  classifyEvent,
  extractShellPermissions,
  removeRequest,
  replaceList,
  type PendingShellPermission,
} from "./pendingStore";

export type { PendingShellPermission } from "./pendingStore";

// SDK 内部のクライアントパッケージは直接 import できないので、型は公開 API から導く。
type PaseoApi = ReturnType<typeof usePaseo>;
type AgentHandle = ReturnType<PaseoApi["agents"]["ref"]>;

const POLL_MS = 3000;
const EMPTY: readonly PendingShellPermission[] = [];

function warn(what: string, error: unknown) {
  console.warn(`[permission-preview] ${what}`, error);
}

/**
 * エージェントの保留中のシェルコマンド許可要求。
 * ハンドルの pendingPermissions は最後のスナップショットのキャッシュで、許可待ちの間は
 * status も attentionReason も変わらない。そこで次をすべて使う。
 * - タイムラインの permission_requested / permission_resolved（実際に届く信号）
 * - agent_update、status / attentionReason の変化、ターン終了などでの全件 refresh
 * - 表示中とエージェントの実行中は 3 秒ごとの refresh（どの信号が途切れても、出現も消去も 3 秒以内に追いつく安全網）
 * 解決済みの id は墓石（resolved）に覚え、どの経路の一覧もそれを通してから反映する。
 */
export function usePendingShellPermissions(agentId: string): readonly PendingShellPermission[] {
  const paseo = usePaseo();
  // usePaseo() の同一性はホスト次第なので、effect の依存には agentId だけを使う。
  const paseoRef = useRef(paseo);
  paseoRef.current = paseo;
  const handle: AgentHandle = useMemo(() => paseoRef.current.agents.ref(agentId), [agentId]);
  const status = useAgent(agentId, (a) => a.status);
  const attention = useAgent(agentId, (a) => a.attentionReason);

  const [list, setList] = useState<readonly PendingShellPermission[]>(EMPTY);
  const resolvedRef = useRef<Set<string>>(new Set());
  const aliveRef = useRef(true);
  const issuedRef = useRef(0); // 発行した refresh の番号
  const appliedRef = useRef(0); // 反映済みの refresh の最大番号
  const refreshRef = useRef<() => void>(() => {});

  useEffect(() => {
    aliveRef.current = true;
    resolvedRef.current = new Set();
    issuedRef.current = 0;
    appliedRef.current = 0;
    setList(EMPTY);

    const replace = (incoming: PendingShellPermission[]) => {
      if (aliveRef.current) setList((prev) => replaceList(prev, incoming, resolvedRef.current));
    };
    const refresh = () => {
      const ticket = ++issuedRef.current;
      handle
        .refresh()
        .then((result) => {
          // 後から出した refresh がすでに反映済みなら、古い結果は捨てる
          if (!aliveRef.current || ticket < appliedRef.current) return;
          appliedRef.current = ticket;
          replace(extractShellPermissions(result?.agent?.pendingPermissions));
        })
        .catch((error: unknown) => warn("refresh failed", error));
    };
    refreshRef.current = refresh;

    // 起動時はキャッシュ済みの値を先に出し、すぐ全件取り直す
    try {
      replace(extractShellPermissions(handle.pendingPermissions ?? handle.current()?.pendingPermissions));
    } catch (error) {
      warn("failed to read pending permissions", error);
    }
    refresh();

    let unsubscribeUpdates: (() => void) | undefined;
    try {
      unsubscribeUpdates = handle.subscribe((update: unknown) => {
        const agent = (update as { agent?: { pendingPermissions?: unknown } } | null)?.agent;
        if (agent && "pendingPermissions" in agent) replace(extractShellPermissions(agent.pendingPermissions));
      });
    } catch (error) {
      warn("subscribe failed", error);
    }

    let unsubscribeTimeline: (() => void) | undefined;
    try {
      const sub = handle.timeline.subscribe((raw: unknown) => {
        if (!aliveRef.current) return;
        try {
          const action = classifyEvent(raw);
          if (action.type === "requested") {
            const item = action.item;
            setList((prev) => addRequest(prev, item, resolvedRef.current));
            // イベントで足したうえで全件も取り直す（取りこぼしがあっても自己修復する）
            refresh();
          } else if (action.type === "resolved") {
            addTombstone(resolvedRef.current, action.id);
            setList((prev) => removeRequest(prev, action.id));
          } else if (action.type === "refresh") refresh();
        } catch (error) {
          warn("timeline event failed", error);
        }
      });
      unsubscribeTimeline = sub;
      const ready = (sub as { ready?: Promise<unknown> }).ready;
      if (ready && typeof ready.catch === "function") ready.catch((error: unknown) => warn("timeline subscribe failed", error));
    } catch (error) {
      warn("timeline subscribe failed", error);
    }

    return () => {
      aliveRef.current = false;
      for (const off of [unsubscribeUpdates, unsubscribeTimeline]) {
        try {
          off?.();
        } catch (error) {
          warn("unsubscribe failed", error);
        }
      }
    };
  }, [handle]);

  // status / attentionReason が変わったら全件取り直す
  useEffect(() => {
    refreshRef.current();
  }, [status, attention]);

  // 表示中と、エージェントが実行中の間は 3 秒ごとに取り直す。
  // 許可待ちは実行中にしか起きない。イベントが 1 つも届かなくても、出現も消去も 3 秒以内に追いつく。
  const polling = list.length > 0 || status === "running";
  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => refreshRef.current(), POLL_MS);
    return () => clearInterval(timer);
  }, [polling, handle]);

  return list;
}
