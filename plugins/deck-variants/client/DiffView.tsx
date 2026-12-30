import { FlatList } from "@getpaseo/plugin/client/ui";
import { useMemo, useState, type ReactElement } from "react";
import { Text, View } from "react-native";
import type { DiffEntry, DiffResult } from "../shared/variants";
import { useSlideActions } from "./actions";
import { Chip, SmallButton, type Theme } from "./common";
import { EntryRow } from "./EntryRow";

const AUTO_OPEN_LIMIT = 8;
const KINDS = [
  ["changed", "変更"],
  ["added", "追加"],
  ["removed", "削除"],
] as const;
type Kind = (typeof KINDS)[number][0];

export type Diff = Extract<DiffResult, { ok: true }>;

const entryKey = (e: DiffEntry) => `${e.kind}:${e.old?.page ?? "-"}:${e.new?.page ?? "-"}`;

export function DiffView({
  theme,
  workspaceId,
  diff,
  header,
  status,
  padding,
}: {
  theme: Theme;
  workspaceId: string;
  diff: Diff | null;
  header: ReactElement;
  status: ReactElement | null;
  padding: number;
}) {
  const [shown, setShown] = useState<Record<Kind, boolean>>({ changed: true, added: true, removed: true });
  const [all, setAll] = useState<boolean | null>(null);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  const entries = useMemo(
    () => (diff?.entries ?? []).filter((e) => e.kind === "equal-run" || shown[e.kind]),
    [diff, shown],
  );
  const total = diff ? diff.counts.changed + diff.counts.added + diff.counts.removed : 0;
  const isOpen = (e: DiffEntry) =>
    toggled[entryKey(e)] ?? all ?? (e.kind === "changed" && total <= AUTO_OPEN_LIMIT);

  const actionsFor = useSlideActions(workspaceId, diff);

  const setEvery = (value: boolean) => {
    setAll(value);
    setToggled({});
  };

  return (
    <FlatList
      data={entries}
      keyExtractor={entryKey}
      contentContainerStyle={{ padding, gap: 8 }}
      ListHeaderComponent={
        <View style={{ gap: 10, marginBottom: 4 }}>
          {header}
          {diff ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              {KINDS.map(([kind, label]) => (
                <Chip
                  key={kind}
                  theme={theme}
                  label={`${label} ${diff.counts[kind]}`}
                  selected={shown[kind]}
                  onPress={() => setShown((s) => ({ ...s, [kind]: !s[kind] }))}
                />
              ))}
              <SmallButton theme={theme} label="すべて開く" onPress={() => setEvery(true)} />
              <SmallButton theme={theme} label="閉じる" onPress={() => setEvery(false)} />
            </View>
          ) : null}
          {status}
          {diff && total === 0 ? (
            <Text style={{ color: theme.colors.foregroundMuted }}>
              {diff.mode === "pending" ? "取り込む変更はありません。" : "オーバーライドはありません（本家と同一）。"}
            </Text>
          ) : null}
        </View>
      }
      renderItem={({ item }) => (
        <EntryRow
          theme={theme}
          entry={item}
          open={isOpen(item)}
          onToggle={() => setToggled((t) => ({ ...t, [entryKey(item)]: !isOpen(item) }))}
          actions={item.kind === "equal-run" ? [] : actionsFor(item.old, item.new)}
        />
      )}
    />
  );
}
