import { FlatList } from "@getpaseo/plugin/client/ui";
import { useCallback, useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import type { ComposeProject, Container, DockerAction } from "../shared/docker";
import type { Theme } from "./common";
import { ConfirmDialog, LogsDialog, type ConfirmRequest } from "./Dialogs";
import { buildRows, parseQuery, type Row } from "./filter";
import { ContainerRow, GroupRow } from "./Rows";
import { useDockerActions, type useOverview } from "./useDocker";

const ACTION_LABEL: Record<DockerAction, string> = { start: "起動", stop: "停止", restart: "再起動" };

interface ContainerListProps {
  theme: Theme;
  compact: boolean;
  overview: ReturnType<typeof useOverview>;
  query: string;
  /** 一覧の上に出す要素 (タブ・検索など)。 */
  toolbar: ReactNode;
  /** ワークスペースのディレクトリ。compose の working_dir と一致 / 包含するプロジェクトを先頭に出す。 */
  workspaceDirs?: readonly string[];
}

const NO_DIRS: readonly string[] = [];

/** 画面とワークスペースパネルで共有する、compose プロジェクトとコンテナの一覧。 */
export function ContainerList({ theme, compact, overview, query, toolbar, workspaceDirs = NO_DIRS }: ContainerListProps) {
  const c = theme.colors;
  const actions = useDockerActions();
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [confirm, setConfirm] = useState<ConfirmRequest | undefined>();
  const [logsFor, setLogsFor] = useState<Container | undefined>();
  const deferredQuery = useDeferredValue(query);
  const dirsKey = workspaceDirs.join("\n");
  const stableDirs = useMemo(() => (dirsKey ? dirsKey.split("\n") : NO_DIRS), [dirsKey]);

  const data = overview.data;
  const rows = useMemo(
    () => (data ? buildRows(data, { query: deferredQuery, workspaceDirs: stableDirs, overrides }) : []),
    [data, deferredQuery, stableDirs, overrides],
  );

  const toggle = useCallback(
    (key: string) => {
      const row = rows.find((r) => r.kind === "group" && r.key === key);
      if (row?.kind !== "group") return;
      setOverrides((prev) => new Map(prev).set(key, !row.open));
    },
    [rows],
  );

  const { container: runContainer, project: runProject } = actions;
  const onAction = useCallback(
    (container: Container, action: DockerAction) => {
      const label = `コンテナ ${container.name}`;
      if (action === "start") {
        void runContainer(container.id, label, action);
        return;
      }
      setConfirm({
        title: `コンテナを${ACTION_LABEL[action]}`,
        message: `${container.name} を${ACTION_LABEL[action]}します。よろしいですか？`,
        confirmLabel: ACTION_LABEL[action],
        run: () => void runContainer(container.id, label, action),
      });
    },
    [runContainer],
  );
  const onProjectAction = useCallback(
    (project: ComposeProject, action: DockerAction) => {
      if (action === "start") {
        void runProject(project.name, action);
        return;
      }
      setConfirm({
        title: `プロジェクトを${ACTION_LABEL[action]}`,
        message: `プロジェクト ${project.name} のコンテナ ${project.total} 個を${ACTION_LABEL[action]}します。よろしいですか？`,
        confirmLabel: ACTION_LABEL[action],
        run: () => void runProject(project.name, action),
      });
    },
    [runProject],
  );
  const closeConfirm = useCallback(() => setConfirm(undefined), []);
  const closeLogs = useCallback(() => setLogsFor(undefined), []);

  const pad = compact ? 12 : 20;
  const errorMessage = overview.error instanceof Error ? overview.error.message : overview.error ? String(overview.error) : undefined;
  const filtering = parseQuery(deferredQuery).length > 0;

  const header = (
    <View style={{ gap: 10 }}>
      {toolbar}
      {actions.error ? (
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
          <Text selectable style={{ flex: 1, color: c.statusDanger, fontSize: 12 }}>
            {actions.error}
          </Text>
          <Pressable onPress={actions.clearError} accessibilityRole="button" accessibilityLabel="エラーを閉じる" hitSlop={6}>
            <Text style={{ color: c.accent, fontSize: 12 }}>閉じる</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );

  let empty: ReactNode;
  if (errorMessage) {
    empty = (
      <View style={{ alignItems: "center", gap: 10, paddingVertical: 32 }}>
        <Text selectable style={{ color: c.statusDanger, fontSize: 13, textAlign: "center" }}>
          {errorMessage}
        </Text>
        <Pressable
          onPress={() => void overview.refetch()}
          accessibilityRole="button"
          accessibilityLabel="再試行"
          style={{ borderWidth: 1, borderColor: c.border, borderRadius: 6, paddingHorizontal: 14, paddingVertical: 6 }}
        >
          <Text style={{ color: c.foreground, fontSize: 13 }}>再試行</Text>
        </Pressable>
      </View>
    );
  } else if (!data) {
    empty = (
      <View style={{ alignItems: "center", gap: 10, paddingVertical: 32 }}>
        <ActivityIndicator color={c.foregroundMuted} />
        <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>コンテナを取得しています</Text>
      </View>
    );
  } else {
    empty = (
      <View style={{ alignItems: "center", paddingVertical: 32 }}>
        <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>
          {filtering ? "条件に一致するコンテナはありません" : "コンテナがありません"}
        </Text>
      </View>
    );
  }

  const renderItem = ({ item }: { item: Row }) => {
    if (item.kind === "group") {
      return (
        <GroupRow
          theme={theme}
          compact={compact}
          groupKey={item.key}
          title={item.title}
          project={item.project}
          running={item.running}
          total={item.total}
          workingDir={item.workingDir}
          open={item.open}
          highlight={item.highlight}
          busy={item.project ? actions.busy.get(`p:${item.project.name}`) : undefined}
          onToggle={toggle}
          onProjectAction={onProjectAction}
        />
      );
    }
    if (item.kind === "empty") {
      return (
        <Text style={{ color: c.foregroundMuted, fontSize: 12, paddingVertical: 8, paddingHorizontal: 18 }}>
          コンテナはありません (停止済みで削除されています)
        </Text>
      );
    }
    return (
      <ContainerRow
        theme={theme}
        compact={compact}
        container={item.container}
        projectName={item.projectName}
        busyAction={actions.busy.get(`c:${item.container.id}`)}
        locked={!!item.projectName && actions.busy.has(`p:${item.projectName}`)}
        onAction={onAction}
        onLogs={setLogsFor}
      />
    );
  };

  return (
    <>
      <FlatList<Row>
        style={{ flex: 1, backgroundColor: c.surface0 }}
        contentContainerStyle={{ padding: pad, paddingBottom: pad * 2 }}
        data={errorMessage ? [] : rows}
        keyExtractor={(row) => row.key}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={30}
        windowSize={9}
      />
      <ConfirmDialog theme={theme} request={confirm} onClose={closeConfirm} />
      <LogsDialog theme={theme} compact={compact} container={logsFor} onClose={closeLogs} />
    </>
  );
}
