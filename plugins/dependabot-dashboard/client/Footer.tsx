import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Snapshot } from "../shared/alerts";
import { TABULAR, type Theme } from "./common";

type Expanded = "disabled" | "noAccess" | null;

/** 一覧の対象外になったリポジトリの説明。 */
export function DashboardFooter({ theme, snapshot }: { theme: Theme; snapshot: Snapshot }) {
  const c = theme.colors;
  const [expanded, setExpanded] = useState<Expanded>(null);
  const flip = (key: Exclude<Expanded, null>) => setExpanded((cur) => (cur === key ? null : key));
  const list = expanded === "disabled" ? snapshot.disabled : expanded === "noAccess" ? snapshot.noAccess : [];
  return (
    <View style={{ gap: 8, marginTop: 20, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <Text style={[{ color: c.foregroundMuted, fontSize: 12 }, TABULAR]}>アラートなし {snapshot.cleanCount}</Text>
        <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>·</Text>
        <CountToggle
          theme={theme}
          label={`Dependabot 無効 ${snapshot.disabled.length}`}
          open={expanded === "disabled"}
          disabled={snapshot.disabled.length === 0}
          onPress={() => flip("disabled")}
        />
        <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>·</Text>
        <CountToggle
          theme={theme}
          label={`権限がなく確認できない ${snapshot.noAccess.length}`}
          open={expanded === "noAccess"}
          disabled={snapshot.noAccess.length === 0}
          onPress={() => flip("noAccess")}
        />
      </View>
      {snapshot.noAccess.length > 0 ? (
        <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>
          読み取り権限だけのリポジトリは、アラートがあっても GitHub が内容を返しません。0 件とは限りません
        </Text>
      ) : null}
      {list.length > 0 ? (
        <Text selectable style={{ color: c.foreground, fontSize: 12, lineHeight: 18 }}>
          {list.join("\n")}
        </Text>
      ) : null}
    </View>
  );
}

function CountToggle({
  theme,
  label,
  open,
  disabled,
  onPress,
}: {
  theme: Theme;
  label: string;
  open: boolean;
  disabled: boolean;
  onPress(): void;
}) {
  const c = theme.colors;
  if (disabled) return <Text style={[{ color: c.foregroundMuted, fontSize: 12 }, TABULAR]}>{label}</Text>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }}>
      <Text style={[{ color: c.accent, fontSize: 12, textDecorationLine: "underline" }, TABULAR]}>{label}</Text>
    </Pressable>
  );
}
