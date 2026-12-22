import { useRpc } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import {
  addRemoteRpc,
  removeRemoteRpc,
  type Remote,
  renameRemoteRpc,
  setRemoteUrlRpc,
} from "../shared/git";
import { Checkbox, type Colors, type Done, Label, Shell, inputStyle } from "./TagDialogs";

interface CommonProps {
  directory: string;
  colors: Colors;
  onClose: () => void;
  onDone: Done;
}

export function AddRemoteDialog({ directory, colors, onClose, onDone }: CommonProps) {
  const addRemote = useRpc(addRemoteRpc);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [fetch, setFetch] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (input: { name: string; url: string; fetch: boolean }) =>
      addRemote({ directory, ...input }),
    onSuccess(result, input) {
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.fetchError) {
        onDone(
          `リモート「${input.name}」を追加しましたが、fetch に失敗しました: ${result.fetchError}`,
          "error",
        );
      } else {
        onDone(`リモート「${input.name}」を追加しました${input.fetch ? "、fetch しました" : ""}`, "success");
      }
      onClose();
    },
    onError: (err) => setError(String(err)),
  });

  const trimmedName = name.trim();
  const trimmedUrl = url.trim();
  const valid = Boolean(trimmedName && trimmedUrl);
  const submit = () => {
    if (!valid || mutation.isPending) return;
    setError(null);
    mutation.mutate({ name: trimmedName, url: trimmedUrl, fetch });
  };

  return (
    <Shell
      title="リモートを追加"
      colors={colors}
      error={error}
      pending={mutation.isPending}
      primaryLabel="追加"
      primaryDisabled={!valid}
      onClose={onClose}
      onSubmit={submit}
    >
      <View>
        <Label text="名前" colors={colors} />
        <TextInput
          value={name}
          onChangeText={setName}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="origin"
          placeholderTextColor={colors.foregroundMuted}
          onSubmitEditing={submit}
          style={inputStyle(colors)}
        />
      </View>
      <View>
        <Label text="URL" colors={colors} />
        <TextInput
          value={url}
          onChangeText={setUrl}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="https://github.com/owner/repo.git"
          placeholderTextColor={colors.foregroundMuted}
          onSubmitEditing={submit}
          style={inputStyle(colors)}
        />
        <Text style={{ color: colors.foregroundMuted, fontSize: 11, marginTop: 4 }}>
          fetch と push は、デーモンが動いているマシンの git の認証情報で実行します。
        </Text>
      </View>
      <Checkbox label="追加後に fetch" checked={fetch} colors={colors} onPress={() => setFetch(!fetch)} />
    </Shell>
  );
}

export function RemoveRemoteDialog({
  directory,
  name,
  colors,
  onClose,
  onDone,
}: CommonProps & { name: string }) {
  const removeRemote = useRpc(removeRemoteRpc);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => removeRemote({ directory, name }),
    onSuccess(result) {
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onDone(`リモート「${name}」を削除しました`, "success");
      onClose();
    },
    onError: (err) => setError(String(err)),
  });

  return (
    <Shell
      title="リモートを削除"
      colors={colors}
      error={error}
      pending={mutation.isPending}
      primaryLabel="削除"
      destructive
      onClose={onClose}
      onSubmit={() => {
        setError(null);
        mutation.mutate();
      }}
    >
      <Text style={{ color: colors.foreground, fontSize: 13 }}>
        {`リモート「${name}」をこのリポジトリの設定から削除します。`}
      </Text>
      <Text style={{ color: colors.statusWarning, fontSize: 12 }}>
        {`このリモートのリモート追跡ブランチ（${name}/...）と、それを追跡先にしているブランチの upstream 設定も消えます。リモート側のリポジトリは変更しません。`}
      </Text>
    </Shell>
  );
}

export function RenameRemoteDialog({
  directory,
  name,
  colors,
  onClose,
  onDone,
}: CommonProps & { name: string }) {
  const renameRemote = useRpc(renameRemoteRpc);
  const [value, setValue] = useState(name);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (newName: string) => renameRemote({ directory, name, newName }),
    onSuccess(result, newName) {
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onDone(`リモート「${name}」を「${newName}」に変更しました`, "success");
      onClose();
    },
    onError: (err) => setError(String(err)),
  });

  const trimmed = value.trim();
  const invalid = !trimmed || trimmed === name;
  const submit = () => {
    if (invalid || mutation.isPending) return;
    setError(null);
    mutation.mutate(trimmed);
  };

  return (
    <Shell
      title="リモートの名前を変更"
      colors={colors}
      error={error}
      pending={mutation.isPending}
      primaryLabel="変更"
      primaryDisabled={invalid}
      onClose={onClose}
      onSubmit={submit}
    >
      <View>
        <Label text="新しい名前" colors={colors} />
        <TextInput
          value={value}
          onChangeText={setValue}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={colors.foregroundMuted}
          onSubmitEditing={submit}
          style={inputStyle(colors)}
        />
      </View>
      <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
        {`リモート追跡ブランチ（${name}/...）の名前も変わります。グラフの表示ブランチでこのリモートのブランチを個別に選んでいた場合は、選び直してください。`}
      </Text>
    </Shell>
  );
}

export function SetRemoteUrlDialog({
  directory,
  remote,
  colors,
  onClose,
  onDone,
}: CommonProps & { remote: Remote }) {
  const setRemoteUrl = useRpc(setRemoteUrlRpc);
  const [value, setValue] = useState(!remote.masked && remote.url ? remote.url : "");
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (url: string) => setRemoteUrl({ directory, name: remote.name, url }),
    onSuccess(result) {
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onDone(`リモート「${remote.name}」の URL を変更しました`, "success");
      onClose();
    },
    onError: (err) => setError(String(err)),
  });

  const trimmed = value.trim();
  const submit = () => {
    if (!trimmed || mutation.isPending) return;
    setError(null);
    mutation.mutate(trimmed);
  };
  const note = { color: colors.foregroundMuted, fontSize: 11 };

  return (
    <Shell
      title="リモートの URL を変更"
      colors={colors}
      error={error}
      pending={mutation.isPending}
      primaryLabel="変更"
      primaryDisabled={!trimmed}
      onClose={onClose}
      onSubmit={submit}
    >
      <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: 12 }}>
        {`現在: ${remote.url ?? "未設定"}`}
      </Text>
      <View>
        <Label text="新しい URL" colors={colors} />
        <TextInput
          value={value}
          onChangeText={setValue}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="https://github.com/owner/repo.git"
          placeholderTextColor={colors.foregroundMuted}
          onSubmitEditing={submit}
          style={inputStyle(colors)}
        />
      </View>
      {remote.masked ? (
        <Text style={note}>
          現在の URL には認証情報が含まれるため、伏せて表示しています。変更するときは URL 全体を入力してください。
        </Text>
      ) : null}
      {remote.pushUrl !== null ? (
        <Text style={note}>{`push 用の URL（${remote.pushUrl}）は別に設定されており、変更されません。`}</Text>
      ) : null}
    </Shell>
  );
}
