import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import type { Remote } from "../shared/git";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

function IconButton({
  name,
  label,
  color,
  disabled,
  busy,
  colors,
  onPress,
}: {
  name: string;
  label: string;
  color: string;
  disabled?: boolean;
  busy?: boolean;
  colors: Colors;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
        padding: 5,
        borderRadius: 6,
        opacity: disabled ? 0.4 : 1,
        backgroundColor: !disabled && (pressed || hovered) ? colors.surface2 : undefined,
      })}
    >
      {busy ? (
        <ActivityIndicator size="small" color={colors.foregroundMuted} style={{ width: 14, height: 14 }} />
      ) : (
        <Icon name={name} size={14} color={color} />
      )}
    </Pressable>
  );
}

function RemoteRow({
  remote,
  fetching,
  colors,
  onFetch,
  onEditUrl,
  onRename,
  onRemove,
}: {
  remote: Remote;
  fetching: string | null;
  colors: Colors;
  onFetch: (name: string) => void;
  onEditUrl: (remote: Remote) => void;
  onRename: (name: string) => void;
  onRemove: (name: string) => void;
}) {
  const { name } = remote;
  const small = { color: colors.foregroundMuted, fontSize: 11 };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 8, paddingVertical: 4 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>
          {name}
        </Text>
        <Text numberOfLines={1} selectable style={small}>
          {remote.url ?? "URL が設定されていません"}
        </Text>
        {remote.pushUrl !== null ? (
          <Text numberOfLines={1} selectable style={small}>
            {`push: ${remote.pushUrl}`}
          </Text>
        ) : null}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <IconButton
          name="Download"
          label={`${name} から fetch`}
          color={colors.foreground}
          busy={fetching === name}
          disabled={fetching !== null && fetching !== name}
          colors={colors}
          onPress={() => onFetch(name)}
        />
        <IconButton
          name="Link"
          label={`${name} の URL を変更`}
          color={colors.foreground}
          colors={colors}
          onPress={() => onEditUrl(remote)}
        />
        <IconButton
          name="Pencil"
          label={`${name} の名前を変更`}
          color={colors.foreground}
          colors={colors}
          onPress={() => onRename(name)}
        />
        <IconButton
          name="Trash2"
          label={`${name} を削除`}
          color={colors.statusDanger}
          colors={colors}
          onPress={() => onRemove(name)}
        />
      </View>
    </View>
  );
}

export function RemotePanel({
  remotes,
  loading,
  error,
  fetching,
  colors,
  compact,
  onAdd,
  onFetch,
  onEditUrl,
  onRename,
  onRemove,
}: {
  remotes: readonly Remote[] | null;
  loading: boolean;
  error: string | null;
  fetching: string | null;
  colors: Colors;
  compact: boolean;
  onAdd: () => void;
  onFetch: (name: string) => void;
  onEditUrl: (remote: Remote) => void;
  onRename: (name: string) => void;
  onRemove: (name: string) => void;
}) {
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
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Text style={{ flex: 1, color: colors.foregroundMuted, fontSize: 11 }}>リモート</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="リモートを追加"
          onPress={onAdd}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: pressed ? colors.surface2 : colors.surface1,
          })}
        >
          <Icon name="Plus" size={12} color={colors.foreground} />
          <Text style={{ color: colors.foreground, fontSize: 12 }}>追加…</Text>
        </Pressable>
      </View>
      <ScrollView style={{ maxHeight: 260 }} keyboardShouldPersistTaps="handled">
        {loading && !remotes ? <ActivityIndicator color={colors.accent} style={{ padding: 12 }} /> : null}
        {error ? <Text style={{ color: colors.statusDanger, fontSize: 12, padding: 8 }}>{error}</Text> : null}
        {remotes && !error && remotes.length === 0 ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: 12, padding: 8 }}>リモートがありません。</Text>
        ) : null}
        {remotes?.map((remote) => (
          <RemoteRow
            key={remote.name}
            remote={remote}
            fetching={fetching}
            colors={colors}
            onFetch={onFetch}
            onEditUrl={onEditUrl}
            onRename={onRename}
            onRemove={onRemove}
          />
        ))}
      </ScrollView>
    </View>
  );
}
