import { type PluginWorkspacePanelProps, useRpc } from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { type Commit, createTagRpc, deleteTagRpc, pushTagRpc } from "../shared/git";

export type Colors = PluginWorkspacePanelProps["theme"]["colors"];
export type Done = (message: string, variant: "success" | "error") => void;

interface CommonProps {
  directory: string;
  remotes: string[];
  colors: Colors;
  onClose: () => void;
  onDone: Done;
}

function defaultRemote(remotes: string[]): string {
  return remotes.includes("origin") ? "origin" : (remotes[0] ?? "");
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

export function Checkbox({
  label,
  checked,
  colors,
  onPress,
}: {
  label: string;
  checked: boolean;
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
      <Text style={{ flex: 1, color: colors.foreground, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

function RemoteChips({
  remotes,
  value,
  colors,
  onChange,
}: {
  remotes: string[];
  value: string;
  colors: Colors;
  onChange: (remote: string) => void;
}) {
  if (remotes.length < 2) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {remotes.map((remote) => (
        <Chip key={remote} label={remote} active={remote === value} colors={colors} onPress={() => onChange(remote)} />
      ))}
    </View>
  );
}

export function Shell({
  title,
  colors,
  error,
  pending,
  primaryLabel,
  primaryDisabled,
  destructive,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  colors: Colors;
  error: string | null;
  pending: boolean;
  primaryLabel: string;
  primaryDisabled?: boolean;
  destructive?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const disabled = pending || Boolean(primaryDisabled);
  // The theme has no foreground for statusDanger, so a destructive action is drawn as an outline.
  const primaryBg = destructive ? colors.surface1 : colors.accent;
  const primaryFg = destructive ? colors.statusDanger : colors.accentForeground;
  return (
    <Modal title={title} open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Modal.Content>
        {children}
        {error ? <Text style={{ color: colors.statusDanger, fontSize: 12 }}>{error}</Text> : null}
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="キャンセル"
            onPress={onClose}
            style={({ pressed }) => ({
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: pressed ? colors.surface2 : colors.surface1,
            })}
          >
            <Text style={{ color: colors.foreground, fontSize: 13 }}>キャンセル</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={primaryLabel}
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={onSubmit}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: destructive ? colors.statusDanger : colors.accent,
              backgroundColor: primaryBg,
              opacity: disabled ? 0.5 : 1,
            }}
          >
            {pending ? <ActivityIndicator size="small" color={primaryFg} /> : null}
            <Text style={{ color: primaryFg, fontSize: 13 }}>{primaryLabel}</Text>
          </Pressable>
        </View>
      </Modal.Content>
    </Modal>
  );
}

export const inputStyle = (colors: Colors) => ({
  borderWidth: 1,
  borderColor: colors.border,
  borderRadius: 6,
  paddingHorizontal: 8,
  paddingVertical: 6,
  color: colors.foreground,
  backgroundColor: colors.surface0,
  fontSize: 13,
});

export function Label({ text, colors }: { text: string; colors: Colors }) {
  return <Text style={{ color: colors.foregroundMuted, fontSize: 12, marginBottom: 4 }}>{text}</Text>;
}

export function CreateTagDialog({
  directory,
  commit,
  remotes,
  colors,
  onClose,
  onDone,
}: CommonProps & { commit: Commit }) {
  const createTag = useRpc(createTagRpc);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [push, setPush] = useState(false);
  const [remote, setRemote] = useState(defaultRemote(remotes));
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (input: { name: string; pushTo: string | null }) =>
      createTag({ directory, commit: commit.hash, name: input.name, message, pushTo: input.pushTo }),
    onSuccess(result, input) {
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.pushError) {
        onDone(`タグ「${input.name}」を作成しましたが、push に失敗しました: ${result.pushError}`, "error");
      } else {
        onDone(
          `タグ「${input.name}」を作成しました${input.pushTo ? `、${input.pushTo} に push しました` : ""}`,
          "success",
        );
      }
      onClose();
    },
    onError: (err) => setError(String(err)),
  });

  const trimmed = name.trim();
  const submit = () => {
    if (!trimmed || mutation.isPending) return;
    setError(null);
    mutation.mutate({ name: trimmed, pushTo: push && remote ? remote : null });
  };

  return (
    <Shell
      title="タグを作成"
      colors={colors}
      error={error}
      pending={mutation.isPending}
      primaryLabel="作成"
      primaryDisabled={!trimmed}
      onClose={onClose}
      onSubmit={submit}
    >
      <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: 12 }}>
        {`${commit.hash.slice(0, 7)} ${commit.subject}`}
      </Text>
      <View>
        <Label text="タグ名" colors={colors} />
        <TextInput
          value={name}
          onChangeText={setName}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="v1.0.0"
          placeholderTextColor={colors.foregroundMuted}
          onSubmitEditing={submit}
          style={inputStyle(colors)}
        />
      </View>
      <View>
        <Label text="メッセージ" colors={colors} />
        <TextInput
          value={message}
          onChangeText={setMessage}
          multiline
          numberOfLines={3}
          autoCapitalize="none"
          placeholderTextColor={colors.foregroundMuted}
          style={{ ...inputStyle(colors), minHeight: 64, textAlignVertical: "top" }}
        />
        <Text style={{ color: colors.foregroundMuted, fontSize: 11, marginTop: 4 }}>
          入力すると注釈付きタグ（git tag -a）、空なら軽量タグになります。
        </Text>
      </View>
      {remotes.length > 0 ? (
        <View style={{ gap: 6 }}>
          <Checkbox label="作成後にリモートへ push" checked={push} colors={colors} onPress={() => setPush(!push)} />
          {push ? <RemoteChips remotes={remotes} value={remote} colors={colors} onChange={setRemote} /> : null}
        </View>
      ) : null}
    </Shell>
  );
}

export function DeleteTagDialog({
  directory,
  name,
  remotes,
  colors,
  onClose,
  onDone,
}: CommonProps & { name: string }) {
  const deleteTag = useRpc(deleteTagRpc);
  const [alsoRemote, setAlsoRemote] = useState(false);
  const [remote, setRemote] = useState(defaultRemote(remotes));
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (target: string | null) => deleteTag({ directory, name, remote: target }),
    onSuccess(result, target) {
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onDone(`タグ「${name}」を削除しました${target ? `（${target} からも削除）` : ""}`, "success");
      onClose();
    },
    onError: (err) => setError(String(err)),
  });

  return (
    <Shell
      title="タグを削除"
      colors={colors}
      error={error}
      pending={mutation.isPending}
      primaryLabel="削除"
      destructive
      onClose={onClose}
      onSubmit={() => {
        setError(null);
        mutation.mutate(alsoRemote && remote ? remote : null);
      }}
    >
      <Text style={{ color: colors.foreground, fontSize: 13 }}>{`タグ「${name}」をローカルから削除します。`}</Text>
      {remotes.length > 0 ? (
        <View style={{ gap: 6 }}>
          <Checkbox
            label="リモートからも削除"
            checked={alsoRemote}
            colors={colors}
            onPress={() => setAlsoRemote(!alsoRemote)}
          />
          {alsoRemote ? <RemoteChips remotes={remotes} value={remote} colors={colors} onChange={setRemote} /> : null}
        </View>
      ) : null}
    </Shell>
  );
}

export function PushTagDialog({
  directory,
  name,
  remotes,
  colors,
  onClose,
  onDone,
}: CommonProps & { name: string }) {
  const pushTag = useRpc(pushTagRpc);
  const [remote, setRemote] = useState(defaultRemote(remotes));
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => pushTag({ directory, name, remote }),
    onSuccess(result) {
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onDone(`タグ「${name}」を ${remote} に push しました`, "success");
      onClose();
    },
    onError: (err) => setError(String(err)),
  });

  return (
    <Shell
      title="タグを push"
      colors={colors}
      error={error}
      pending={mutation.isPending}
      primaryLabel="push"
      primaryDisabled={!remote}
      onClose={onClose}
      onSubmit={() => {
        setError(null);
        mutation.mutate();
      }}
    >
      <RemoteChips remotes={remotes} value={remote} colors={colors} onChange={setRemote} />
      <Text style={{ color: colors.foreground, fontSize: 13 }}>{`タグ「${name}」を ${remote} に push します。`}</Text>
    </Shell>
  );
}
