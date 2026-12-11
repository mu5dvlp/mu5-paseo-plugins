import { Icon } from "@getpaseo/plugin/client/ui";
import { memo } from "react";
import { Pressable, Text, View } from "react-native";
import { SEVERITIES, type DependabotAlert, type RepoAlerts } from "../shared/alerts";
import { formatRelative, type FilteredRepo } from "./filter";
import { SEVERITY_LABEL, SeverityBadge, TABULAR, type Theme } from "./common";

interface RepoRowProps {
  theme: Theme;
  compact: boolean;
  item: FilteredRepo;
  open: boolean;
  onToggle(name: string): void;
  onOpenUrl(url: string): void;
}

/** リポジトリの見出し行。開閉と GitHub を開くボタンは兄弟の Pressable にする (入れ子にしない)。 */
export const RepoRow = memo(function RepoRow({ theme, compact, item, open, onToggle, onOpenUrl }: RepoRowProps) {
  const c = theme.colors;
  const { repo, counts } = item;
  const badges = (
    <View style={{ flexDirection: "row", gap: 4, flexShrink: 0 }}>
      {SEVERITIES.filter((s) => counts[s] > 0).map((s) => (
        <SeverityBadge key={s} theme={theme} severity={s} count={counts[s]} />
      ))}
    </View>
  );
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        marginTop: 8,
        backgroundColor: c.surface1,
        borderColor: c.border,
        borderWidth: 1,
        borderRadius: 8,
      }}
    >
      <Pressable
        onPress={() => onToggle(repo.nameWithOwner)}
        accessibilityRole="button"
        accessibilityLabel={`${repo.nameWithOwner}、アラート ${item.alerts.length} 件`}
        accessibilityState={{ expanded: open }}
        style={{
          flex: 1,
          minWidth: 0,
          gap: 6,
          paddingVertical: compact ? 8 : 10,
          paddingLeft: compact ? 8 : 12,
        }}
      >
       <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name={open ? "ChevronDown" : "ChevronRight"} size={18} color={c.foregroundMuted} />
        <Text numberOfLines={1} style={{ flexShrink: 1, color: c.foreground, fontSize: 14, fontWeight: "600" }}>
          {repo.nameWithOwner}
        </Text>
        {repo.isPrivate ? <Icon name="Lock" size={13} color={c.foregroundMuted} /> : null}
        {compact ? null : badges}
       </View>
       {compact ? <View style={{ paddingLeft: 24 }}>{badges}</View> : null}
      </Pressable>
      <Pressable
        onPress={() => onOpenUrl(`${repo.url}/security/dependabot`)}
        accessibilityRole="link"
        accessibilityLabel={`${repo.nameWithOwner} の Dependabot を GitHub で開く`}
        hitSlop={6}
        style={{ padding: 8 }}
      >
        <Icon name="ExternalLink" size={16} color={c.foregroundMuted} />
      </Pressable>
    </View>
  );
});

interface AlertRowProps {
  theme: Theme;
  compact: boolean;
  repo: RepoAlerts;
  alert: DependabotAlert;
  /** 日単位に丸めた現在時刻。日が変わるまで同じ値。 */
  /** 1 時間単位に丸めた現在時刻。 */
  now: number;
  onOpenUrl(url: string): void;
}

function detailParts(alert: DependabotAlert, now: number): string[] {
  const parts = [alert.manifestPath];
  if (alert.requirements) parts.push(`${alert.requirements} → ${alert.patchedVersion ?? "修正版なし"}`);
  else parts.push(alert.patchedVersion ? `修正版 ${alert.patchedVersion}` : "修正版なし");
  if (alert.scope === "development") parts.push("開発用");
  if (alert.relationship === "transitive") parts.push("間接依存");
  parts.push(alert.cveId ?? alert.ghsaId);
  const age = formatRelative(alert.createdAt, now);
  if (age) parts.push(age);
  return parts.filter((p) => p.trim() !== "");
}

export const AlertRow = memo(function AlertRow({ theme, compact, repo, alert, now, onOpenUrl }: AlertRowProps) {
  const c = theme.colors;
  const pr = alert.pullRequest;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 4,
        marginLeft: compact ? 6 : 14,
        borderLeftWidth: 1,
        borderLeftColor: c.border,
      }}
    >
      <Pressable
        onPress={() => onOpenUrl(alert.url)}
        accessibilityRole="link"
        accessibilityLabel={`${SEVERITY_LABEL[alert.severity]}、${repo.name} の ${alert.packageName}、${alert.summary}`}
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          gap: 8,
          paddingVertical: 8,
          paddingLeft: compact ? 8 : 12,
        }}
      >
        <View style={{ width: 40, alignItems: "flex-start" }}>
          <SeverityBadge theme={theme} severity={alert.severity} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, color: c.foreground, fontSize: 13, fontWeight: "600" }}>
              {alert.packageName}
            </Text>
            <Text numberOfLines={1} style={{ color: c.foregroundMuted, fontSize: 11 }}>
              {alert.ecosystem}
            </Text>
          </View>
          <Text numberOfLines={2} style={{ color: c.foreground, fontSize: 12 }}>
            {alert.summary}
          </Text>
          <Text numberOfLines={2} style={[{ color: c.foregroundMuted, fontSize: 11 }, TABULAR]}>
            {detailParts(alert, now).join(" · ")}
          </Text>
        </View>
      </Pressable>
      {pr ? (
        <Pressable
          onPress={() => onOpenUrl(pr.url)}
          accessibilityRole="link"
          accessibilityLabel={`プルリクエスト #${pr.number} を開く`}
          style={{
            marginTop: 8,
            marginRight: 8,
            borderWidth: 1,
            borderColor: c.border,
            borderRadius: 6,
            paddingHorizontal: 8,
            paddingVertical: 3,
          }}
        >
          <Text style={[{ color: c.accent, fontSize: 11, fontWeight: "600" }, TABULAR]}>PR #{pr.number}</Text>
        </Pressable>
      ) : null}
    </View>
  );
});

