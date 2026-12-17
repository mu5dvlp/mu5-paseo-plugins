import type { PluginButtonContentProps, PluginButtonIconProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import { formatDeviceId } from "../shared/profiles";
import { useBindings, useProfiles } from "./hooks";

/** ヘッダーボタンのアイコン。バインド済みなら右上に印を付け、プロファイル名を添える。 */
export function BindingIcon(props: PluginButtonIconProps) {
  const { values } = useBindings();
  const profiles = useProfiles();
  const dir = values?.workspaceBindings[props.workspaceId];
  const name = dir ? (profiles.data?.find((p) => p.dir === dir)?.name ?? dir) : undefined;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Icon name="Globe" size={props.size} color={props.color} />
      {name ? (
        <Text numberOfLines={1} style={{ color: props.color, fontSize: 12, maxWidth: props.layout.compact ? 56 : 120 }}>
          {name}
        </Text>
      ) : null}
    </View>
  );
}

export function BindingPopover({ theme, workspaceId, close }: PluginButtonContentProps) {
  const { values, update, saveError } = useBindings();
  const profiles = useProfiles();
  const current = values?.workspaceBindings[workspaceId];
  const usable = (profiles.data ?? []).filter((p) => p.hasClaudeExtension);

  const bind = (dir: string | undefined) => {
    void update((v) => {
      const next = { ...v.workspaceBindings };
      if (dir) next[workspaceId] = dir;
      else delete next[workspaceId];
      return { ...v, workspaceBindings: next };
    });
    close();
  };

  return (
    <View style={{ padding: 8, gap: 6, minWidth: 240 }}>
      <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
        Chrome プロファイル (Claude in Chrome)
      </Text>
      {profiles.isLoading ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>読み込み中…</Text> : null}
      {!profiles.isLoading && usable.length === 0 ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          拡張が入っているプロファイルが見つかりません。
        </Text>
      ) : null}
      {usable.map((p) => {
        const selected = p.dir === current;
        return (
          <Pressable
            key={p.dir}
            onPress={() => bind(p.dir)}
            style={{
              paddingVertical: 6,
              paddingHorizontal: 8,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: selected ? theme.colors.accent : theme.colors.border,
              backgroundColor: selected ? theme.colors.surface2 : "transparent",
            }}
          >
            <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>
              {selected ? "✓ " : ""}
              {p.name}
            </Text>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>{p.email || p.dir}</Text>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>{formatDeviceId(p.deviceId)}</Text>
          </Pressable>
        );
      })}
      {current ? (
        <Pressable onPress={() => bind(undefined)} style={{ paddingVertical: 6, paddingHorizontal: 8 }}>
          <Text style={{ color: theme.colors.statusDanger, fontSize: 13 }}>解除</Text>
        </Pressable>
      ) : null}
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
        変更は、このあと開くエージェントから反映されます。
      </Text>
      {saveError ? <Text style={{ color: theme.colors.statusDanger, fontSize: 11 }}>{String(saveError)}</Text> : null}
    </View>
  );
}
