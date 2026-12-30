import { Pressable, Text, View } from "react-native";
import type { DiffEntry, DiffLine } from "../shared/variants";
import { HIGHLIGHT, MONO, SmallButton, type Theme } from "./common";

const KIND_LABEL = { changed: "変更", added: "追加", removed: "削除" } as const;

export type EntryAction = { label: string; onPress(): void };

function entryTitle(entry: DiffEntry & { kind: keyof typeof KIND_LABEL }): string {
  const slide = (entry.new ?? entry.old)!;
  const target = slide.page === 0 ? "front-matter" : `p.${slide.page}「${slide.heading || "(見出しなし)"}」`;
  return `${KIND_LABEL[entry.kind]} ${target}`;
}

function equalTitle(entry: DiffEntry): string {
  const first = entry.new!.page;
  const last = first + entry.count - 1;
  const range = (from: number, to: number) => (from === to ? `p.${from}` : `p.${from}–${to}`);
  if (first > 0) return `変更なし ${range(first, last)}`;
  return last === 0 ? "変更なし front-matter" : `変更なし front-matter・${range(1, last)}`;
}

function Line({ theme, line }: { theme: Theme; line: DiffLine }) {
  const c = theme.colors;
  const tint = line.type === "add" ? c.statusSuccess : line.type === "del" ? c.statusDanger : null;
  const sign = line.type === "add" ? "+" : line.type === "del" ? "−" : " ";
  const text = [MONO, { fontSize: theme.fontSize?.code ?? 12, color: line.type === "ctx" ? c.foregroundMuted : c.foreground }];
  return (
    <View style={{ flexDirection: "row", paddingHorizontal: 6 }}>
      {/* テーマ色の形式に依存しないよう、透過は重ねた View の opacity で作る */}
      {tint ? (
        <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: tint, opacity: 0.14 }} />
      ) : null}
      <Text style={[...text, { width: 16 }]}>{sign}</Text>
      <Text selectable style={[...text, { flex: 1, minWidth: 0 }]}>
        {line.segments
          ? line.segments.map((s, i) => (
              <Text key={i} style={[MONO, s.hl ? HIGHLIGHT : null]}>
                {s.text}
              </Text>
            ))
          : line.text || " "}
      </Text>
    </View>
  );
}

export function EntryRow({
  theme,
  entry,
  open,
  onToggle,
  actions,
}: {
  theme: Theme;
  entry: DiffEntry;
  open: boolean;
  onToggle(): void;
  actions: EntryAction[];
}) {
  const c = theme.colors;
  if (entry.kind === "equal-run") {
    return <Text style={{ color: c.foregroundMuted, fontSize: 12, paddingVertical: 4 }}>{equalTitle(entry)}</Text>;
  }
  const title = entryTitle({ ...entry, kind: entry.kind });
  const adds = entry.hunks.filter((l) => l.type === "add").length;
  const dels = entry.hunks.filter((l) => l.type === "del").length;
  return (
    <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 8, overflow: "hidden", backgroundColor: c.surface1 }}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={`${title} 追加${adds}行 削除${dels}行`}
        accessibilityState={{ expanded: open }}
        style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, padding: 10 }}
      >
        <Text style={{ color: c.foregroundMuted, width: 12 }}>{open ? "▾" : "▸"}</Text>
        <Text style={{ color: c.foreground, fontSize: theme.fontSize?.base ?? 14, fontWeight: "600", flexShrink: 1 }}>{title}</Text>
        <Text style={{ color: c.statusSuccess, fontSize: 12 }}>+{adds}</Text>
        <Text style={{ color: c.statusDanger, fontSize: 12 }}>−{dels}</Text>
        {entry.conflict ? <Text style={{ color: c.statusWarning, fontSize: 12, fontWeight: "600" }}>⚠ 競合の可能性</Text> : null}
      </Pressable>
      {open ? (
        <View style={{ borderTopWidth: 1, borderColor: c.border, backgroundColor: c.surface0 }}>
          {entry.conflict ? (
            <Text style={{ color: c.statusWarning, fontSize: 12, padding: 8 }}>
              競合の可能性: バリアント側が優先され、反映されないことがある
            </Text>
          ) : null}
          <View style={{ paddingVertical: 4 }}>
            {entry.hunks.map((line, i) => (
              <Line key={i} theme={theme} line={line} />
            ))}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 8 }}>
            {actions.map((a) => (
              <SmallButton key={a.label} theme={theme} label={a.label} onPress={a.onPress} />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}
