import type { PluginButtonContentProps, PluginButtonIconProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect } from "react";
import { Pressable, Text, View } from "react-native";
import { DEFAULT_LABEL, setButtonLabel } from "./buttonRegistry";
import { ProfileAvatar } from "./ProfileAvatar";
import { formatDeviceId } from "../shared/profiles";
import { CopyButton } from "./CopyButton";
import { useBindings, useProfiles, useRefreshProfiles } from "./hooks";
import { RefreshButton } from "./RefreshButton";

/**
 * ヘッダーボタンのアイコン。ホストはアイコン枠を 16×16 に固定するので、ここには地球儀だけを描く。
 * バインド中のプロファイル名はボタンのラベルとして出す（未選択なら "Browser"）。
 * ラベルは命令的な `update` でしか変えられないため、設定を購読できるこの部品から書き換える。
 */
export function BindingIcon(props: PluginButtonIconProps) {
  const { values } = useBindings();
  const profiles = useProfiles();
  const dir = values?.workspaceBindings[props.workspaceId];
  const name = dir ? (profiles.data?.find((p) => p.dir === dir)?.name ?? dir) : undefined;
  useEffect(() => {
    setButtonLabel(props.workspaceId, name ?? DEFAULT_LABEL);
  }, [props.workspaceId, name]);
  return <Icon name="Globe" size={props.size} color={props.color} />;
}

export function BindingPopover({ theme, workspaceId, close }: PluginButtonContentProps) {
  const { values, update, saveError } = useBindings();
  const profiles = useProfiles();
  const { refresh, refreshing } = useRefreshProfiles();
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
    <View style={{ flex: 1, minHeight: 0, padding: 8, gap: 6, minWidth: 240 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ flex: 1, color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
          Chrome プロファイル (Claude in Chrome)
        </Text>
        <RefreshButton theme={theme} refreshing={refreshing} onPress={refresh} />
      </View>
      <ScrollView style={{ flexShrink: 1, minHeight: 0 }} contentContainerStyle={{ gap: 6 }}>
      {profiles.isLoading ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>読み込み中…</Text> : null}
      {profiles.error ? (
        <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>{String(profiles.error)}</Text>
      ) : null}
      {!profiles.isLoading && !profiles.error && usable.length === 0 ? (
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
              flexDirection: "row",
              // 縦中央に置くと行の高さ次第で位置が半端な px になり、丸の上が欠ける。上揃えで固定する。
              alignItems: "flex-start",
              gap: 8,
              paddingVertical: 6,
              paddingHorizontal: 8,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: selected ? theme.colors.accent : theme.colors.border,
              backgroundColor: selected ? theme.colors.surface2 : "transparent",
            }}
          >
            <ProfileAvatar theme={theme} dir={p.dir} name={p.name} size={28} style={{ marginTop: 4 }} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>
                {selected ? "✓ " : ""}
                {p.name}
              </Text>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>{p.email || p.dir}</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, flexShrink: 1 }}>{formatDeviceId(p.deviceId)}</Text>
                {p.deviceId ? <CopyButton theme={theme} value={p.deviceId} label="deviceId" /> : null}
              </View>
            </View>
          </Pressable>
        );
      })}
      </ScrollView>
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
