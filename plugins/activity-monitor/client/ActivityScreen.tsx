import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useTerminals } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { Chip, Empty, GroupHeader, Row, SummaryCard, TABULAR, TextButton, type Theme } from "./common";
import {
  activeScheduleCount,
  blockingCount,
  breakdown,
  breakdownText,
  formatClock,
  formatElapsed,
  groupByProject,
  upcomingSchedules,
  SCHEDULE_HORIZON_MS,
  type AgentRow,
  type CategoryId,
} from "./model";
import { SCREEN_INTERVAL_MS, useSchedules, useSnapshot } from "./useActivity";

export const SCREEN_ID = "activity";

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

const KIND_LABEL = { running: "実行中", waiting: "操作待ち", background: "バックグラウンド" } as const;

function AgentLine({ theme, agent, now, onOpen }: { theme: Theme; agent: AgentRow; now: number; onOpen?: (id: string) => void }) {
  const c = theme.colors;
  const detail = [
    agent.model ? `${agent.provider} / ${agent.model}` : agent.provider,
    agent.kind === "background" ? undefined : `${formatElapsed(agent.since, now)}経過`,
  ]
    .filter(Boolean)
    .join(" ・ ");
  return (
    <Row
      theme={theme}
      accessibilityLabel={`${agent.title} を開く`}
      onPress={onOpen ? () => onOpen(agent.id) : undefined}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Text style={{ color: c.foreground, fontSize: 14, flexShrink: 1 }} numberOfLines={1}>
          {agent.title}
        </Text>
        <Chip theme={theme} label={KIND_LABEL[agent.kind]} tone={agent.kind === "waiting" ? "warning" : agent.kind === "running" ? "success" : "muted"} />
        {agent.isHelper ? <Chip theme={theme} label="補助" tone="muted" /> : null}
      </View>
      <Text style={{ color: c.foregroundMuted, fontSize: 12, ...TABULAR }} numberOfLines={2}>
        {detail}
        {agent.pendingPermissions ? ` ・ 許可待ち ${agent.pendingPermissions}` : ""}
        {agent.backgroundWork ? ` ・ 残したシェル・モニター ${agent.backgroundWork}` : ""}
        {agent.heartbeats ? ` ・ ハートビート ${agent.heartbeats}` : ""}
      </Text>
    </Row>
  );
}

function AgentGroups({
  theme,
  agents,
  now,
  onOpen,
}: {
  theme: Theme;
  agents: readonly AgentRow[];
  now: number;
  onOpen?: (id: string) => void;
}) {
  const groups = useMemo(() => groupByProject(agents), [agents]);
  return (
    <>
      {groups.map((project) =>
        project.workspaces.map((ws) => (
          <View key={`${project.key}:${ws.key}`}>
            <GroupHeader theme={theme} project={project.title} workspace={ws.title} />
            {ws.items.map((agent) => (
              <AgentLine key={agent.id} theme={theme} agent={agent} now={now} onOpen={onOpen} />
            ))}
          </View>
        )),
      )}
    </>
  );
}

function ListTitle({ theme, title, hint }: { theme: Theme; title: string; hint?: string }) {
  const c = theme.colors;
  return (
    <View style={{ gap: 2, marginTop: 16, marginBottom: 6 }}>
      <Text accessibilityRole="header" style={{ color: c.foreground, fontSize: 14, fontWeight: "600" }}>
        {title}
      </Text>
      {hint ? <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{hint}</Text> : null}
    </View>
  );
}

export function ActivityScreen({ theme, layout, navigation, host }: PluginScreenProps) {
  const c = theme.colors;
  const compact = layout.compact;
  const snapshot = useSnapshot(SCREEN_INTERVAL_MS);
  const schedules = useSchedules(true);
  const terminals = useTerminals({ where: (t) => !t.isScript });
  const now = useNow(5_000);
  const data = snapshot.data;
  const pad = compact ? 12 : 24;
  const [selected, setSelected] = useState<CategoryId | null>(null);

  const onOpen = navigation?.openAgent
    ? (agentId: string) => navigation.openAgent({ agentId, serverId: host.id })
    : undefined;

  const running = useMemo(() => data?.agents.filter((a) => a.kind === "running") ?? [], [data]);
  const background = useMemo(() => data?.agents.filter((a) => a.kind === "background") ?? [], [data]);
  const waiting = useMemo(() => data?.agents.filter((a) => a.kind === "waiting") ?? [], [data]);
  const scripts = useMemo(() => groupByProject(data?.scripts ?? []), [data]);
  const upcoming = useMemo(() => (schedules.data ? upcomingSchedules(schedules.data, now) : []), [schedules.data, now]);

  const blocking = data ? blockingCount(data) : 0;
  const scriptCount = (data?.scripts.length ?? 0) + (data?.setups.length ?? 0);

  let banner: { title: string; text: string; color: string };
  if (!data) {
    banner = {
      title: snapshot.error ? "状態を取得できません" : "確認しています…",
      text: snapshot.error instanceof Error ? snapshot.error.message : "",
      color: snapshot.error ? c.statusWarning : c.foregroundMuted,
    };
  } else if (blocking === 0) {
    banner = { title: "今 Paseo を閉じても大丈夫", text: "", color: c.statusSuccess };
  } else {
    banner = { title: `閉じると止まるもの: ${blocking} 件`, text: breakdownText(breakdown(data)), color: c.statusWarning };
  }

  const cards: { id: CategoryId; label: string; count: number; tone: "warning" | "danger" | "neutral" }[] = [
    {
      id: "running",
      label: "動いているエージェント",
      count: running.length,
      tone: "warning",
    },
    {
      id: "background",
      label: "バックグラウンド作業",
      count: background.length,
      tone: "warning",
    },
    {
      id: "waiting",
      label: "ユーザー待ち",
      count: waiting.length,
      tone: "danger",
    },
    {
      id: "scripts",
      label: "スクリプト / セットアップ",
      count: scriptCount,
      tone: "warning",
    },
    {
      id: "terminals",
      label: "ターミナル",
      count: terminals.length,
      tone: "neutral",
    },
    {
      id: "schedules",
      label: "スケジュール",
      count: upcoming.length,
      tone: "neutral",
    },
    {
      id: "idle",
      label: "待機中エージェント",
      count: data?.idleAgents ?? 0,
      tone: "neutral",
    },
  ];

  const show = (id: CategoryId) => selected === null || selected === id;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.surface0 }} contentContainerStyle={{ padding: pad, paddingBottom: pad + 24, maxWidth: 860, width: "100%", alignSelf: "center" }}>
      <View style={{ gap: compact ? 10 : 14 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text numberOfLines={2} style={{ flex: 1, color: c.foregroundMuted, fontSize: 12 }}>
            このホスト ({host.label}) で動いているもの
            {data ? ` · ${formatElapsed(new Date(data.fetchedAt).toISOString(), now) || "0 秒"}前に更新` : ""}
          </Text>
          <Pressable
            onPress={() => {
              void snapshot.refetch();
              void schedules.refetch();
            }}
            disabled={snapshot.isFetching}
            accessibilityRole="button"
            accessibilityLabel={snapshot.isFetching ? "取得中" : "稼働状況を更新"}
            accessibilityState={{ disabled: snapshot.isFetching, busy: snapshot.isFetching }}
            style={{ flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: c.border, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5 }}
          >
            {snapshot.isFetching ? <ActivityIndicator size="small" color={c.foregroundMuted} /> : <Icon name="RefreshCw" size={14} color={c.foreground} />}
            <Text style={[{ color: c.foreground, fontSize: 12 }, TABULAR]}>{snapshot.isFetching ? "取得中" : "更新"}</Text>
          </Pressable>
        </View>

        <View
          accessibilityRole="summary"
          accessibilityLabel={banner.title}
          style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 10, rowGap: 2, borderWidth: 1, borderColor: banner.color, borderRadius: 8, backgroundColor: c.surface1, paddingVertical: 8, paddingHorizontal: 12 }}
        >
          <Text style={{ color: banner.color, fontSize: 14, fontWeight: "600" }}>{banner.title}</Text>
          {banner.text ? <Text style={{ color: c.foregroundMuted, fontSize: 12, flexShrink: 1 }}>{banner.text}</Text> : null}
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: compact ? 6 : 10 }}>
          {cards.map((card) => (
            <SummaryCard
              key={card.id}
              theme={theme}
              compact={compact}
              label={card.label}
              count={card.count}
              tone={card.tone}
              selected={selected === card.id}
              onPress={() => setSelected(selected === card.id ? null : card.id)}
            />
          ))}
        </View>

        {selected !== null ? (
          <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
            <TextButton theme={theme} label="すべて表示" onPress={() => setSelected(null)} />
          </View>
        ) : null}
      </View>

      {show("waiting") && (waiting.length > 0 || selected === "waiting") ? (
        <>
          <ListTitle theme={theme} title="ユーザー待ち" hint="許可の確認などで止まっているエージェント。閉じるとこの待ちも失われます。" />
          {waiting.length === 0 ? <Empty theme={theme} text="なし" /> : <AgentGroups theme={theme} agents={waiting} now={now} onOpen={onOpen} />}
        </>
      ) : null}

      {show("running") && (running.length > 0 || selected === "running") ? (
        <>
          <ListTitle theme={theme} title="動いているエージェント" hint="補助エージェントを含みます。" />
          {running.length === 0 ? <Empty theme={theme} text="なし" /> : <AgentGroups theme={theme} agents={running} now={now} onOpen={onOpen} />}
        </>
      ) : null}

      {show("background") && (background.length > 0 || selected === "background") ? (
        <>
          <ListTitle theme={theme} title="バックグラウンド作業" hint="アイドルでも、シェルやモニターを残しているエージェント。" />
          {background.length === 0 ? <Empty theme={theme} text="なし" /> : <AgentGroups theme={theme} agents={background} now={now} onOpen={onOpen} />}
        </>
      ) : null}

      {show("scripts") && (scriptCount > 0 || selected === "scripts") ? (
        <>
          <ListTitle theme={theme} title="スクリプト / セットアップ" />
          {scriptCount === 0 ? <Empty theme={theme} text="実行中のスクリプトはありません" /> : null}
          {scripts.map((project) =>
            project.workspaces.map((ws) => (
              <View key={`${project.key}:${ws.key}`}>
                <GroupHeader theme={theme} project={project.title} workspace={ws.title} />
                {ws.items.map((s) => (
                  <Row key={s.key} theme={theme} accessibilityLabel={s.scriptName}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <Text style={{ color: c.foreground, fontSize: 14 }}>{s.scriptName}</Text>
                      <Chip theme={theme} label={s.type === "service" ? "サービス" : "スクリプト"} tone="success" />
                      {s.port ? <Chip theme={theme} label={`:${s.port}`} tone="muted" /> : null}
                      {s.health === "unhealthy" ? <Chip theme={theme} label="異常" tone="danger" /> : null}
                    </View>
                  </Row>
                ))}
              </View>
            )),
          )}
          {data?.setups.map((s) => (
            <Row key={s.workspaceId} theme={theme} accessibilityLabel="セットアップ">
              <Text style={{ color: c.foreground, fontSize: 14 }}>
                {s.projectName} / {s.workspaceName}: セットアップ実行中
              </Text>
            </Row>
          ))}
        </>
      ) : null}

      {selected === "terminals" ? (
        <>
          <ListTitle theme={theme} title="ターミナル" />
          <Empty theme={theme} text={`開いているターミナルは ${terminals.length} 件です。実行中かどうかは SDK から分からないので、数だけ出します (閉じると終了しますが、件数には含めません)。`} />
        </>
      ) : null}

      {show("schedules") && (upcoming.length > 0 || selected === "schedules" || schedules.error) ? (
        <>
          <ListTitle theme={theme} title="スケジュール" hint={`今後 ${SCHEDULE_HORIZON_MS / 3_600_000} 時間以内に動く予定。Paseo を閉じている間は動きません。`} />
          {schedules.error ? (
            <Empty theme={theme} text={`取得できません: ${schedules.error instanceof Error ? schedules.error.message : String(schedules.error)}`} />
          ) : !schedules.data ? (
            <Empty theme={theme} text="確認しています…" />
          ) : upcoming.length === 0 ? (
            <Empty theme={theme} text={`なし (有効なスケジュール ${activeScheduleCount(schedules.data)} 件)`} />
          ) : (
            upcoming.map((s) => (
              <Row key={s.id} theme={theme} accessibilityLabel={s.name ?? s.id}>
                <Text style={{ color: c.foreground, fontSize: 14 }} numberOfLines={1}>
                  {s.name ?? s.id}
                </Text>
                <Text style={{ color: c.foregroundMuted, fontSize: 12, ...TABULAR }}>
                  次回 {formatClock(s.nextRunAt as string, now)}
                  {s.cadence ? ` ・ ${s.cadence}` : ""}
                </Text>
              </Row>
            ))
          )}
        </>
      ) : null}

      {selected === "idle" ? (
        <>
          <ListTitle theme={theme} title="待機中 (idle) のエージェント" />
          <Empty theme={theme} text={`${data?.idleAgents ?? 0} 件。閉じても止まるものがないため、一覧には出しません。`} />
        </>
      ) : null}

      <Text style={{ color: c.foregroundMuted, fontSize: 12, marginTop: 24, lineHeight: 18 }}>
        注: Claude Code が自分の中で動かす Task サブエージェントは Paseo のエージェントではなく、SDK から見えません。親のエージェントが実行中なら「動いているエージェント」に出ますが、サブエージェントだけを区別することはできません。ターミナルは実行中かどうかを判別できないため、数だけを出します。
      </Text>
    </ScrollView>
  );
}
