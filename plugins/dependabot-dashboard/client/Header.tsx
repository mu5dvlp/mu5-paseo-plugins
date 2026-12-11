import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { SEVERITIES, type Overview, type Severity, type SeverityCounts } from "../shared/alerts";
import { formatRelative, type Filters, type OwnerCount } from "./filter";
import { Chip, SEVERITY_LABEL, SeverityBadge, TABULAR, type Theme } from "./common";

interface HeaderProps {
  theme: Theme;
  compact: boolean;
  login?: string;
  fetchedAt?: string;
  now: number;
  overview?: Overview;
  /** 取得 RPC 自体の失敗など。 */
  queryError?: string;
  refreshDisabled: boolean;
  onRefresh(): void;
  warnings: readonly string[];
  tileCounts: SeverityCounts;
  ownerCounts: OwnerCount[];
  filters: Filters;
  filtering: boolean;
  hasRows: boolean;
  onFilters(patch: Partial<Filters>): void;
  onClear(): void;
  onExpandAll(): void;
  onCollapseAll(): void;
}

function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export function DashboardHeader(props: HeaderProps) {
  const { theme, compact, filters } = props;
  const c = theme.colors;
  const refreshing = props.overview?.refreshing ?? false;
  const progress = props.overview?.progress;
  const error = props.overview?.error ?? props.queryError;
  return (
    <View style={{ gap: compact ? 10 : 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text numberOfLines={2} style={{ flex: 1, color: c.foregroundMuted, fontSize: 12 }}>
          {props.login ? `${props.login} で閲覧できるリポジトリ` : "Dependabot アラート"}
          {props.fetchedAt ? ` · ${formatRelative(props.fetchedAt, props.now)}に更新` : ""}
        </Text>
        <Pressable
          onPress={props.onRefresh}
          disabled={props.refreshDisabled || refreshing}
          accessibilityRole="button"
          accessibilityLabel={refreshing ? "取得中" : "アラートを更新"}
          accessibilityState={{ disabled: props.refreshDisabled || refreshing, busy: refreshing }}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            borderWidth: 1,
            borderColor: c.border,
            borderRadius: 6,
            paddingHorizontal: 10,
            paddingVertical: 5,
          }}
        >
          {refreshing ? (
            <ActivityIndicator size="small" color={c.foregroundMuted} />
          ) : (
            <Icon name="RefreshCw" size={14} color={c.foreground} />
          )}
          <Text style={[{ color: c.foreground, fontSize: 12 }, TABULAR]}>
            {refreshing ? (progress ? `${progress.done} / ${progress.total} リポジトリ` : "取得中") : "更新"}
          </Text>
        </Pressable>
      </View>

      {error ? (
        <Text selectable style={{ color: c.statusDanger, fontSize: 12 }}>
          取得に失敗しました: {error}
        </Text>
      ) : null}

      {props.warnings.length > 0 ? (
        <View style={{ gap: 2 }}>
          <Text style={{ color: c.statusWarning, fontSize: 12 }}>一部のリポジトリを取得できませんでした</Text>
          {props.warnings.slice(0, 3).map((w, i) => (
            <Text key={i} selectable numberOfLines={2} style={{ color: c.statusWarning, fontSize: 11 }}>
              {w}
            </Text>
          ))}
          {props.warnings.length > 3 ? (
            <Text style={{ color: c.statusWarning, fontSize: 11 }}>ほか {props.warnings.length - 3} 件</Text>
          ) : null}
        </View>
      ) : null}

      <View style={{ flexDirection: "row", gap: compact ? 6 : 10 }}>
        {SEVERITIES.map((severity) => (
          <SeverityTile
            key={severity}
            theme={theme}
            compact={compact}
            severity={severity}
            count={props.tileCounts[severity]}
            selected={filters.severities.includes(severity)}
            onPress={() => props.onFilters({ severities: toggle(filters.severities, severity) })}
          />
        ))}
      </View>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          backgroundColor: c.surface2,
          borderColor: c.border,
          borderWidth: 1,
          borderRadius: 8,
          paddingHorizontal: 10,
        }}
      >
        <Icon name="Search" size={15} color={c.foregroundMuted} />
        <TextInput
          value={filters.query}
          onChangeText={(query) => props.onFilters({ query })}
          placeholder="パッケージ・リポジトリ・概要・GHSA/CVE・パスで検索"
          placeholderTextColor={c.foregroundMuted}
          accessibilityLabel="アラートを検索"
          autoCapitalize="none"
          autoCorrect={false}
          style={{ flex: 1, minWidth: 0, paddingVertical: 8, color: c.foreground, fontSize: 13 }}
        />
      </View>

      {props.ownerCounts.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {props.ownerCounts.map(({ owner, count }) => (
            <Chip
              key={owner}
              theme={theme}
              label={owner}
              count={count}
              selected={filters.owners.includes(owner)}
              onPress={() => props.onFilters({ owners: toggle(filters.owners, owner) })}
            />
          ))}
        </ScrollView>
      ) : null}

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <Chip theme={theme} label="修正版あり" selected={filters.fixable} onPress={() => props.onFilters({ fixable: !filters.fixable })} />
        <Chip theme={theme} label="PR あり" selected={filters.withPr} onPress={() => props.onFilters({ withPr: !filters.withPr })} />
        <Chip
          theme={theme}
          label="開発用の依存を除く"
          selected={filters.excludeDev}
          onPress={() => props.onFilters({ excludeDev: !filters.excludeDev })}
        />
        {props.filtering ? <TextButton theme={theme} label="絞り込みを解除" onPress={props.onClear} /> : null}
      </View>

      {props.hasRows ? (
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 12 }}>
          <TextButton theme={theme} label="すべて開く" onPress={props.onExpandAll} />
          <TextButton theme={theme} label="すべて閉じる" onPress={props.onCollapseAll} />
        </View>
      ) : null}
    </View>
  );
}

export function TextButton({ theme, label, onPress }: { theme: Theme; label: string; onPress(): void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6}>
      <Text style={{ color: theme.colors.accent, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
}

function SeverityTile({
  theme,
  compact,
  severity,
  count,
  selected,
  onPress,
}: {
  theme: Theme;
  compact: boolean;
  severity: Severity;
  count: number;
  selected: boolean;
  onPress(): void;
}) {
  const c = theme.colors;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${SEVERITY_LABEL[severity]} ${count} 件`}
      accessibilityState={{ selected }}
      style={{
        flex: 1,
        minWidth: 0,
        gap: 2,
        paddingVertical: compact ? 6 : 10,
        paddingHorizontal: compact ? 8 : 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: selected ? c.accent : c.border,
        backgroundColor: selected ? c.surface2 : c.surface1,
      }}
    >
      <View style={{ flexDirection: "row" }}>
        <SeverityBadge theme={theme} severity={severity} />
      </View>
      <Text style={[{ color: c.foreground, fontSize: compact ? 18 : 22, fontWeight: "600" }, TABULAR]}>{count}</Text>
    </Pressable>
  );
}
