import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import type { Branch, BranchSelection } from "../shared/git";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

/** Toolbar label for a selection. */
export function selectionLabel(selection: BranchSelection): string {
  if (selection.mode === "all") return "全ブランチ";
  if (selection.mode === "head") return "HEAD のみ";
  const count = selection.refs.length;
  return count === 1 ? shortName(selection.refs[0]!) : `${count} ブランチ`;
}

function shortName(ref: string): string {
  return ref.replace(/^refs\/(heads|remotes)\//, "");
}

function isChecked(selection: BranchSelection, ref: string): boolean {
  if (selection.mode === "all") return true;
  if (selection.mode === "head") return false;
  return selection.refs.includes(ref);
}

/**
 * Toggle one branch. From "all" every other branch stays selected; from "head" only this branch
 * is selected.
 */
function toggle(selection: BranchSelection, ref: string, branches: readonly Branch[]): BranchSelection {
  const current =
    selection.mode === "all"
      ? branches.map((branch) => branch.ref)
      : selection.mode === "head"
        ? []
        : selection.refs;
  const refs = current.includes(ref) ? current.filter((item) => item !== ref) : [...current, ref];
  return refs.length === 0 ? { mode: "head", refs: [] } : { mode: "custom", refs };
}

function Chip({
  label,
  active,
  colors,
  onPress,
}: {
  label: string;
  active: boolean;
  colors: Colors;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => ({
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: active ? colors.accent : colors.border,
        backgroundColor: active ? colors.accent : pressed ? colors.surface2 : colors.surface1,
      })}
    >
      <Text style={{ color: active ? colors.accentForeground : colors.foreground, fontSize: 12 }}>
        {label}
      </Text>
    </Pressable>
  );
}

function BranchRow({
  label,
  checked,
  current,
  missing,
  colors,
  onPress,
}: {
  label: string;
  checked: boolean;
  current?: boolean;
  missing?: boolean;
  colors: Colors;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: 28,
        paddingHorizontal: 8,
        borderRadius: 4,
        backgroundColor: pressed || hovered ? colors.surface2 : undefined,
      })}
    >
      <View
        style={{
          width: 14,
          height: 14,
          borderRadius: 3,
          borderWidth: 1,
          borderColor: checked ? colors.accent : colors.border,
          backgroundColor: checked ? colors.accent : undefined,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {checked ? <Icon name="Check" size={10} color={colors.accentForeground} /> : null}
      </View>
      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          color: missing ? colors.foregroundMuted : colors.foreground,
          fontSize: 12,
          fontWeight: current ? "600" : "400",
          textDecorationLine: missing ? "line-through" : "none",
        }}
      >
        {label}
      </Text>
      {current ? <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>現在</Text> : null}
      {missing ? <Text style={{ color: colors.statusWarning, fontSize: 11 }}>見つかりません</Text> : null}
    </Pressable>
  );
}

/** Dropdown under the toolbar for choosing which branches the graph shows. */
export function BranchPicker({
  selection,
  branches,
  loading,
  error,
  colors,
  compact,
  onChange,
}: {
  selection: BranchSelection;
  branches: readonly Branch[] | null;
  loading: boolean;
  error: string | null;
  colors: Colors;
  compact: boolean;
  onChange: (selection: BranchSelection) => void;
}) {
  const [filter, setFilter] = useState("");
  const list = branches ?? [];
  const needle = filter.trim().toLowerCase();
  const shown = needle ? list.filter((branch) => branch.name.toLowerCase().includes(needle)) : list;
  const local = shown.filter((branch) => branch.kind === "local");
  const remote = shown.filter((branch) => branch.kind === "remote");
  const known = useMemo(() => new Set(list.map((branch) => branch.ref)), [list]);
  const missing =
    selection.mode === "custom" && branches ? selection.refs.filter((ref) => !known.has(ref)) : [];
  const current = list.find((branch) => branch.current);

  const section = (title: string, items: readonly Branch[]) =>
    items.length ? (
      <View style={{ marginBottom: 6 }}>
        <Text style={{ color: colors.foregroundMuted, fontSize: 11, paddingHorizontal: 8, paddingVertical: 4 }}>
          {title}
        </Text>
        {items.map((branch) => (
          <BranchRow
            key={branch.ref}
            label={branch.name}
            checked={isChecked(selection, branch.ref)}
            current={branch.current}
            colors={colors}
            onPress={() => onChange(toggle(selection, branch.ref, list))}
          />
        ))}
      </View>
    ) : null;

  return (
    <View
      style={{
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        backgroundColor: colors.surface1,
        paddingHorizontal: compact ? 10 : 14,
        paddingVertical: 8,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <Chip
          label="全ブランチ"
          active={selection.mode === "all"}
          colors={colors}
          onPress={() => onChange({ mode: "all", refs: [] })}
        />
        <Chip
          label="HEAD のみ"
          active={selection.mode === "head"}
          colors={colors}
          onPress={() => onChange({ mode: "head", refs: [] })}
        />
        {current ? (
          <Chip
            label={current.upstream ? "現在のブランチと追跡先" : "現在のブランチ"}
            active={false}
            colors={colors}
            onPress={() => {
              const upstream = current.upstream && known.has(current.upstream) ? current.upstream : null;
              onChange({ mode: "custom", refs: upstream ? [current.ref, upstream] : [current.ref] });
            }}
          />
        ) : null}
      </View>
      <TextInput
        value={filter}
        onChangeText={setFilter}
        placeholder="ブランチを絞り込む"
        placeholderTextColor={colors.foregroundMuted}
        autoCapitalize="none"
        autoCorrect={false}
        style={{
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 6,
          paddingHorizontal: 8,
          paddingVertical: 4,
          color: colors.foreground,
          backgroundColor: colors.surface0,
          fontSize: 12,
        }}
      />
      <ScrollView style={{ maxHeight: 260 }} keyboardShouldPersistTaps="handled">
        {loading && !branches ? <ActivityIndicator color={colors.accent} style={{ padding: 12 }} /> : null}
        {error ? <Text style={{ color: colors.statusDanger, fontSize: 12, padding: 8 }}>{error}</Text> : null}
        {section("ローカル", local)}
        {section("リモート", remote)}
        {missing.length ? (
          <View style={{ marginBottom: 6 }}>
            <Text style={{ color: colors.foregroundMuted, fontSize: 11, paddingHorizontal: 8, paddingVertical: 4 }}>
              削除されたブランチ（タップで選択から外す）
            </Text>
            {missing.map((ref) => (
              <BranchRow
                key={ref}
                label={shortName(ref)}
                checked
                missing
                colors={colors}
                onPress={() => onChange(toggle(selection, ref, list))}
              />
            ))}
          </View>
        ) : null}
        {branches && shown.length === 0 && !missing.length ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: 12, padding: 8 }}>
            {needle ? "一致するブランチがありません。" : "ブランチがありません。"}
          </Text>
        ) : null}
      </ScrollView>
    </View>
  );
}
