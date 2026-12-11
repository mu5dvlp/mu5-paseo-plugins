import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { FlatList } from "@getpaseo/plugin/client/ui";
import { useCallback, useDeferredValue, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { DashboardFooter } from "./Footer";
import { DashboardHeader } from "./Header";
import { AlertRow, RepoRow } from "./Rows";
import { useNow, useOpenUrl, type Theme } from "./common";
import {
  EMPTY_FILTERS,
  buildRows,
  defaultOpen,
  filterRepos,
  isFiltering,
  parseQuery,
  ownerCounts,
  severityTileCounts,
  type Filters,
  type FlatRow,
} from "./filter";
import { useOverview, useRefresh, useSnapshot } from "./useDashboard";

export const SCREEN_ID = "alerts";

export function AlertsScreen({ theme, layout }: PluginScreenProps) {
  const compact = layout.compact;
  const c = theme.colors;
  const now = useNow();
  // 行の再描画を 1 時間に 1 回に抑えるため、時間単位に丸めて渡す。
  const hour = Math.floor(now / 3_600_000) * 3_600_000;
  const openUrl = useOpenUrl();
  const overviewQuery = useOverview();
  const overview = overviewQuery.data;
  const refresh = useRefresh();
  const snapshotQuery = useSnapshot(overview?.snapshot?.fetchedAt, overview?.snapshot?.login);
  const snapshot = snapshotQuery.data ?? undefined;

  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(new Map());
  // 入力は即座に反映し、重い絞り込みは遅らせる。
  const deferredQuery = useDeferredValue(filters.query);
  const effective = useMemo(() => ({ ...filters, query: deferredQuery }), [filters, deferredQuery]);

  const repos = snapshot?.repos;
  const filtered = useMemo(() => (repos ? filterRepos(repos, effective) : []), [repos, effective]);
  const tileCounts = useMemo(
    () => severityTileCounts(repos ?? [], effective),
    [repos, effective],
  );
  const owners = useMemo(() => ownerCounts(repos ?? [], effective), [repos, effective]);
  const rows = useMemo(
    () => buildRows(filtered, overrides, defaultOpen(effective, filtered.length)),
    [filtered, overrides, effective],
  );
  const filtering = isFiltering(filters);

  // 検索の有無が切り替わったら、手で開閉した状態を捨てて既定に戻す。
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const applyFilters = useCallback((next: Filters) => {
    if (parseQuery(filtersRef.current.query).length > 0 !== parseQuery(next.query).length > 0) {
      setOverrides(new Map());
    }
    filtersRef.current = next;
    setFilters(next);
  }, []);
  const patchFilters = useCallback(
    (patch: Partial<Filters>) => applyFilters({ ...filtersRef.current, ...patch }),
    [applyFilters],
  );
  const clearFilters = useCallback(() => applyFilters(EMPTY_FILTERS), [applyFilters]);
  const toggleRepo = useCallback(
    (name: string) => {
      const item = filtered.find((f) => f.repo.nameWithOwner === name);
      if (!item) return;
      const open = rows.some((r) => r.kind === "repo" && r.item === item && r.open);
      setOverrides((prev) => new Map(prev).set(name, !open));
    },
    [filtered, rows],
  );
  const setAll = useCallback(
    (open: boolean) => setOverrides(new Map(filtered.map((f) => [f.repo.nameWithOwner, open]))),
    [filtered],
  );

  const pad = compact ? 12 : 20;
  const queryError = overviewQuery.error ? String(overviewQuery.error) : snapshotQuery.error ? String(snapshotQuery.error) : undefined;
  const retry = () => refresh.mutate();

  // 初回: まだ結果が無い
  if (!snapshot) {
    const failed = !!(overview?.error ?? queryError) && !overview?.refreshing && !snapshotQuery.isFetching;
    return (
      <View style={{ flex: 1, backgroundColor: c.surface0, alignItems: "center", justifyContent: "center", padding: pad, gap: 10 }}>
        {failed ? (
          <>
            <Text selectable style={{ color: c.statusDanger, fontSize: 13, textAlign: "center" }}>
              取得に失敗しました: {overview?.error ?? queryError}
            </Text>
            <Pressable
              onPress={retry}
              accessibilityRole="button"
              accessibilityLabel="再試行"
              style={{ borderWidth: 1, borderColor: c.border, borderRadius: 6, paddingHorizontal: 14, paddingVertical: 6 }}
            >
              <Text style={{ color: c.foreground, fontSize: 13 }}>再試行</Text>
            </Pressable>
          </>
        ) : (
          <>
            <ActivityIndicator color={c.foregroundMuted} />
            <Text style={{ color: c.foreground, fontSize: 13 }}>Dependabot アラートを取得しています</Text>
            <Text style={{ color: c.foregroundMuted, fontSize: 12, textAlign: "center" }}>
              リポジトリが多いと 1 分ほどかかります。
            </Text>
            {overview?.progress ? (
              <Text style={{ color: c.foregroundMuted, fontSize: 12, fontVariant: ["tabular-nums"] }}>
                {overview.progress.done} / {overview.progress.total} リポジトリ
              </Text>
            ) : null}
          </>
        )}
      </View>
    );
  }

  const header = (
    <DashboardHeader
      theme={theme}
      compact={compact}
      login={snapshot.login}
      fetchedAt={snapshot.fetchedAt}
      now={now}
      overview={overview}
      queryError={queryError}
      refreshDisabled={refresh.isPending}
      onRefresh={retry}
      warnings={snapshot.warnings}
      tileCounts={tileCounts}
      ownerCounts={owners}
      filters={filters}
      filtering={filtering}
      hasRows={filtered.length > 0}
      onFilters={patchFilters}
      onClear={clearFilters}
      onExpandAll={() => setAll(true)}
      onCollapseAll={() => setAll(false)}
    />
  );

  return (
    <FlatList<FlatRow>
      style={{ flex: 1, backgroundColor: c.surface0 }}
      contentContainerStyle={{ padding: pad, paddingBottom: pad * 2 }}
      data={rows}
      keyExtractor={(row) => row.key}
      renderItem={({ item }) => renderRow(item, theme, compact, toggleRepo, openUrl, hour)}
      ListHeaderComponent={header}
      ListEmptyComponent={
        <EmptyState theme={theme} noAlerts={snapshot.repos.length === 0} onClear={clearFilters} />
      }
      ListFooterComponent={<DashboardFooter theme={theme} snapshot={snapshot} />}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={30}
      windowSize={9}
    />
  );
}

function renderRow(
  row: FlatRow,
  theme: Theme,
  compact: boolean,
  onToggle: (name: string) => void,
  onOpenUrl: (url: string) => void,
  now: number,
) {
  return row.kind === "repo" ? (
    <RepoRow theme={theme} compact={compact} item={row.item} open={row.open} onToggle={onToggle} onOpenUrl={onOpenUrl} />
  ) : (
    <AlertRow theme={theme} compact={compact} repo={row.repo} alert={row.alert} now={now} onOpenUrl={onOpenUrl} />
  );
}

function EmptyState({ theme, noAlerts, onClear }: { theme: Theme; noAlerts: boolean; onClear(): void }) {
  const c = theme.colors;
  return (
    <View style={{ alignItems: "center", gap: 8, paddingVertical: 32 }}>
      <Text style={{ color: c.foreground, fontSize: 14 }}>
        {noAlerts ? "未対応のアラートはありません" : "条件に一致するアラートはありません"}
      </Text>
      {noAlerts ? null : (
        <Pressable onPress={onClear} accessibilityRole="button" accessibilityLabel="絞り込みを解除">
          <Text style={{ color: c.accent, fontSize: 13 }}>絞り込みを解除</Text>
        </Pressable>
      )}
    </View>
  );
}
