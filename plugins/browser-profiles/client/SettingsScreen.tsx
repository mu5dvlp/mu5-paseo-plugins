import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsSection, TextInput } from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { formatDeviceId } from "../shared/profiles";
import { CopyButton } from "./CopyButton";
import { ProfileAvatar } from "./ProfileAvatar";
import { PROFILES_QUERY_KEY, useBindings, useProfiles } from "./hooks";

export function SettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const profiles = useProfiles();
  const queryClient = useQueryClient();
  const { values, update, saveError } = useBindings();
  const [path, setPath] = useState("");
  const [profileDir, setProfileDir] = useState<string | undefined>(undefined);
  const muted = { color: theme.colors.foregroundMuted, fontSize: 12 } as const;
  const usable = (profiles.data ?? []).filter((p) => p.hasClaudeExtension);
  const nameOf = (dir: string) => profiles.data?.find((p) => p.dir === dir)?.name ?? dir;

  const addBinding = () => {
    const trimmed = path.trim();
    if (!trimmed.startsWith("/") || !profileDir) return;
    void update((v) => ({
      ...v,
      pathBindings: [...v.pathBindings.filter((b) => b.path !== trimmed), { path: trimmed, profileDir }],
    }));
    setPath("");
  };

  return (
    <View style={{ gap: 16 }}>
      <SettingsSection title="Chrome プロファイル">
        <SettingsCard>
          <SettingsAction
            label="再読み込み"
            hint="Chrome のプロファイルと、Claude in Chrome 拡張の deviceId を読み直します。"
            actionLabel="再読み込み"
            onPress={() => void queryClient.invalidateQueries({ queryKey: PROFILES_QUERY_KEY })}
          />
          <View style={{ padding: layout.compact ? 8 : 12, gap: 8 }}>
            {profiles.isLoading ? <Text style={muted}>読み込み中…</Text> : null}
            {profiles.error ? <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>{String(profiles.error)}</Text> : null}
            {profiles.data?.length === 0 ? <Text style={muted}>Chrome のプロファイルが見つかりません。</Text> : null}
            {(profiles.data ?? []).map((p) => (
              <View key={p.dir} style={{ flexDirection: "row", gap: 10, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
                <ProfileAvatar theme={theme} dir={p.dir} name={p.name} size={32} />
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
                  {p.name} <Text style={muted}>({p.dir})</Text>
                </Text>
                <Text style={muted}>{p.email || "(アカウント無し)"}</Text>
                <Text style={muted}>拡張: {p.hasClaudeExtension ? "あり" : "なし"}</Text>
                <Text style={muted}>表示名: {p.displayName ?? p.defaultDisplayName ?? "未設定"}</Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                  <Text style={muted} selectable>
                    deviceId: {formatDeviceId(p.deviceId)}
                  </Text>
                  {p.deviceId ? <CopyButton theme={theme} value={p.deviceId} label="deviceId" /> : null}
                </View>
                {p.error ? <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>{p.error}</Text> : null}
                </View>
              </View>
            ))}
          </View>
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="パスのバインド">
        <SettingsCard>
          <View style={{ padding: layout.compact ? 8 : 12, gap: 10 }}>
            <Text style={muted}>
              ワークスペースに個別のバインドが無いとき、エージェントの作業ディレクトリがこのパス以下なら、最も長く一致したものを使います。
            </Text>
            {(values?.pathBindings ?? []).map((b) => (
              <View key={b.path} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                <ProfileAvatar theme={theme} dir={b.profileDir} name={nameOf(b.profileDir)} size={24} style={{ marginTop: 4 }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>{b.path}</Text>
                  <Text style={muted}>{nameOf(b.profileDir)}</Text>
                </View>
                <Pressable
                  onPress={() => void update((v) => ({ ...v, pathBindings: v.pathBindings.filter((x) => x.path !== b.path) }))}
                >
                  <Text style={{ color: theme.colors.statusDanger, fontSize: 13 }}>削除</Text>
                </Pressable>
              </View>
            ))}
            <TextInput
              value={path}
              onChangeText={setPath}
              placeholder="/Users/me/projects/client-a"
              placeholderTextColor={theme.colors.foregroundMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={{
                color: theme.colors.foreground,
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: 6,
                paddingHorizontal: 8,
                paddingVertical: 6,
                fontSize: 13,
              }}
            />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {usable.map((p) => {
                const selected = p.dir === profileDir;
                return (
                  <Pressable
                    key={p.dir}
                    onPress={() => setProfileDir(p.dir)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      paddingVertical: 4,
                      paddingHorizontal: 8,
                      borderRadius: 6,
                      borderWidth: 1,
                      borderColor: selected ? theme.colors.accent : theme.colors.border,
                      backgroundColor: selected ? theme.colors.surface2 : "transparent",
                    }}
                  >
                    <ProfileAvatar theme={theme} dir={p.dir} name={p.name} size={18} />
                    <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>{p.name}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable
              onPress={addBinding}
              disabled={!path.trim().startsWith("/") || !profileDir}
              style={{
                alignSelf: "flex-start",
                paddingVertical: 6,
                paddingHorizontal: 12,
                borderRadius: 6,
                backgroundColor: theme.colors.accent,
                opacity: path.trim().startsWith("/") && profileDir ? 1 : 0.4,
              }}
            >
              <Text style={{ color: theme.colors.accentForeground, fontSize: 13 }}>追加</Text>
            </Pressable>
            {saveError ? <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>{String(saveError)}</Text> : null}
          </View>
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}
