import { memo, useCallback, useEffect, useState } from "react";
import {
  useAgent,
  useAgents,
  useComposers,
  usePaseo,
  useWorkspaces,
  type AgentRef,
  type PluginSidebarViewProps,
} from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { Pressable, ScrollView, Text, View } from "react-native";
import {
  currentTurnKey,
  doneMetadataKey,
  followUpStatus,
  importedMetadataKey,
  needsImport,
} from "../shared/follow-up";
import { scaled } from "./text-scale";

const labels = {
  permission: "許可待ち",
  running: "実行中",
  waiting: "処理待ち",
  unread: "未確認",
  error: "エラー未確認",
  draft: "下書きあり",
  reply: "返信待ち",
} as const;

const statusColors = {
  permission: "statusWarning",
  running: "accent",
  waiting: "foregroundMuted",
  unread: "statusSuccess",
  error: "statusDanger",
  draft: "accent",
  reply: "foreground",
} as const satisfies Record<keyof typeof labels, keyof PluginSidebarViewProps["theme"]["colors"]>;

const DraftObserver = memo(function DraftObserver({
  reference,
  onChange,
}: {
  reference: AgentRef;
  onChange(key: string, value: boolean): void;
}) {
  const [composer] = useComposers({ agentId: reference.id });
  const hasDraft = Boolean(composer?.prompt.trim());
  useEffect(() => {
    if (!hasDraft) return;
    onChange(reference.key, true);
    return () => onChange(reference.key, false);
  }, [hasDraft, onChange, reference.key]);
  return null;
});

function FollowUpRow({
  reference,
  view,
  hasDraft,
  textScale,
}: {
  reference: AgentRef;
  view: PluginSidebarViewProps;
  hasDraft: boolean;
  textScale: number;
}) {
  const session = useAgent(reference, (agent) => ({
    title: agent.title?.trim() || agent.id.slice(0, 8),
    status: followUpStatus(agent, hasDraft),
    turnKey: currentTurnKey(agent.metadata),
    shouldImport: needsImport(agent),
  }));
  const paseo = usePaseo();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [dismissedTurn, setDismissedTurn] = useState<string | null>(null);
  const shouldImport = session?.shouldImport ?? false;
  useEffect(() => {
    if (!shouldImport) return;
    async function preserveUnread() {
      await paseo.agents.ref(reference).setMetadata({ [importedMetadataKey]: true });
    }
    void preserveUnread().catch((error: unknown) =>
      console.warn("対応中の未確認状態を保存できませんでした", error),
    );
  }, [paseo, reference, shouldImport]);

  if (!session?.status) return null;
  const { theme } = view;
  const { title, status, turnKey } = session;
  const mayDismiss = status !== "running" && status !== "permission" && status !== "waiting";
  if (mayDismiss && dismissedTurn === turnKey) return null;

  async function markDone() {
    setSaving(true);
    try {
      await paseo.agents.ref(reference).setMetadata({ [doneMetadataKey]: turnKey });
      setDismissedTurn(turnKey);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      toast.show(`完了にできませんでした（${detail}）`, { variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  const active = view.active.agent?.key === reference.key;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", borderRadius: 6, backgroundColor: active ? theme.colors.surface2 : undefined }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}、${labels[status]}`}
        onPress={() => view.navigation.openAgent(reference)}
        style={{ flex: 1, minWidth: 0, paddingVertical: 6, paddingHorizontal: 8, gap: 2 }}
      >
        <Text numberOfLines={1} style={{ color: theme.colors.foreground, fontSize: scaled(textScale, 12) }}>{title}</Text>
        <Text style={{ color: theme.colors[statusColors[status]], fontSize: scaled(textScale, 11) }}>
          {labels[status]}
        </Text>
      </Pressable>
      {mayDismiss ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${title}を完了にする`}
          accessibilityState={{ disabled: saving, busy: saving }}
          disabled={saving}
          onPress={() => void markDone()}
          style={{ paddingVertical: 8, paddingHorizontal: 8 }}
        >
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: scaled(textScale, 11) }}>完了</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function FollowUpSessions({
  view,
  textScale,
  collapsed,
  onToggleCollapsed,
}: {
  view: PluginSidebarViewProps;
  textScale: number;
  collapsed: boolean;
  onToggleCollapsed(): void;
}) {
  const workspaces = useWorkspaces({ where: (workspace) => !workspace.background && !workspace.archivingAt });
  const workspaceKeys = new Set(workspaces.map((reference) => reference.key));
  const [drafts, setDrafts] = useState<ReadonlySet<string>>(() => new Set());
  const onDraftChange = useCallback((key: string, hasDraft: boolean) => {
    setDrafts((previous) => {
      if (hasDraft === previous.has(key)) return previous;
      const next = new Set(previous);
      if (hasDraft) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  const available = useAgents({
    where: (agent) => !agent.background && workspaceKeys.has(agent.workspace.key),
  });
  const sessions = useAgents({
    where: (agent) =>
      !agent.background && workspaceKeys.has(agent.workspace.key) &&
      followUpStatus(agent, drafts.has(agent.ref.key)) !== null,
    orderBy: ["lastActivityAt", "desc"],
  });
  const { theme } = view;
  return (
    <>
      {available.map((reference) => <DraftObserver key={reference.key} reference={reference} onChange={onDraftChange} />)}
      {sessions.length > 0 ? (
        <View style={{ maxHeight: "38%", flexShrink: 1, marginHorizontal: 8, marginBottom: 4, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${collapsed ? "Expand" : "Collapse"} 対応中`}
            accessibilityState={{ expanded: !collapsed }}
            onPress={onToggleCollapsed}
            style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 4, paddingVertical: 4 }}
          >
            <Icon name={collapsed ? "ChevronRight" : "ChevronDown"} size={14} color={theme.colors.foregroundMuted} />
            <Text accessibilityRole="header" style={{ color: theme.colors.foregroundMuted, fontSize: scaled(textScale, 11) }}>
              対応中 ({sessions.length})
            </Text>
          </Pressable>
          {collapsed ? null : (
            <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled">
              {sessions.map((reference) => (
                <FollowUpRow key={reference.key} reference={reference} view={view} hasDraft={drafts.has(reference.key)} textScale={textScale} />
              ))}
            </ScrollView>
          )}
        </View>
      ) : null}
    </>
  );
}
