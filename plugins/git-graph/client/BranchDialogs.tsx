import { useRpc } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import {
  checkoutBranchRpc,
  cherryPickRpc,
  type Commit,
  createBranchRpc,
  deleteBranchRpc,
} from "../shared/git";
import { Checkbox, type Colors, type Done, Label, Shell, inputStyle } from "./TagDialogs";

interface CommonProps {
  directory: string;
  colors: Colors;
  onClose: () => void;
  onDone: Done;
}

const commitLine = (commit: Commit) => `${commit.hash.slice(0, 7)} ${commit.subject}`;

export function CreateBranchDialog({
  directory,
  commit,
  colors,
  onClose,
  onDone,
}: CommonProps & { commit: Commit }) {
  const createBranch = useRpc(createBranchRpc);
  const [name, setName] = useState("");
  const [checkout, setCheckout] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (input: { name: string; checkout: boolean }) =>
      createBranch({ directory, commit: commit.hash, name: input.name, checkout: input.checkout }),
    onSuccess(result, input) {
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.switchError) {
        onDone(
          `ブランチ「${input.name}」を作成しましたが、チェックアウトに失敗しました: ${result.switchError}`,
          "error",
        );
      } else {
        onDone(
          `ブランチ「${input.name}」を作成しました${input.checkout ? "、チェックアウトしました" : ""}`,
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
    mutation.mutate({ name: trimmed, checkout });
  };

  return (
    <Shell
      title="ブランチを作成"
      colors={colors}
      error={error}
      pending={mutation.isPending}
      primaryLabel="作成"
      primaryDisabled={!trimmed}
      onClose={onClose}
      onSubmit={submit}
    >
      <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: 12 }}>
        {commitLine(commit)}
      </Text>
      <View>
        <Label text="ブランチ名" colors={colors} />
        <TextInput
          value={name}
          onChangeText={setName}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="feature/example"
          placeholderTextColor={colors.foregroundMuted}
          onSubmitEditing={submit}
          style={inputStyle(colors)}
        />
      </View>
      <Checkbox
        label="作成後にチェックアウト"
        checked={checkout}
        colors={colors}
        onPress={() => setCheckout(!checkout)}
      />
      {checkout ? (
        <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
          このワークスペースの作業ツリーが切り替わります。エージェントが作業中の場合は注意してください。
        </Text>
      ) : null}
    </Shell>
  );
}

export function CheckoutBranchDialog({
  directory,
  refName,
  name,
  remote,
  colors,
  onClose,
  onDone,
}: CommonProps & { refName: string; name: string; remote: boolean }) {
  const checkoutBranch = useRpc(checkoutBranchRpc);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => checkoutBranch({ directory, ref: refName }),
    onSuccess(result) {
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onDone(`ブランチ「${name}」をチェックアウトしました`, "success");
      onClose();
    },
    onError: (err) => setError(String(err)),
  });

  return (
    <Shell
      title="ブランチをチェックアウト"
      colors={colors}
      error={error}
      pending={mutation.isPending}
      primaryLabel="チェックアウト"
      onClose={onClose}
      onSubmit={() => {
        setError(null);
        mutation.mutate();
      }}
    >
      <Text style={{ color: colors.foreground, fontSize: 13 }}>
        {remote
          ? `リモートブランチ「${name}」を追跡するローカルブランチを作り、切り替えます。`
          : `ブランチ「${name}」に切り替えます。`}
      </Text>
      <Text style={{ color: colors.statusWarning, fontSize: 12 }}>
        このワークスペースの作業ツリーが切り替わります。エージェントが作業中の場合は注意してください。未コミットの変更と衝突するときは、切り替えずにエラーになります。
      </Text>
    </Shell>
  );
}

export function DeleteBranchDialog({
  directory,
  name,
  colors,
  onClose,
  onDone,
}: CommonProps & { name: string }) {
  const deleteBranch = useRpc(deleteBranchRpc);
  const [force, setForce] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (input: boolean) => deleteBranch({ directory, name, force: input }),
    onSuccess(result) {
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onDone(`ブランチ「${name}」を削除しました`, "success");
      onClose();
    },
    onError: (err) => setError(String(err)),
  });

  return (
    <Shell
      title="ブランチを削除"
      colors={colors}
      error={error}
      pending={mutation.isPending}
      primaryLabel="削除"
      destructive
      onClose={onClose}
      onSubmit={() => {
        setError(null);
        mutation.mutate(force);
      }}
    >
      <Text style={{ color: colors.foreground, fontSize: 13 }}>{`ローカルブランチ「${name}」を削除します。`}</Text>
      <Checkbox
        label="マージされていなくても削除する"
        checked={force}
        colors={colors}
        onPress={() => setForce(!force)}
      />
      {force ? (
        <Text style={{ color: colors.statusDanger, fontSize: 12 }}>
          マージされていないコミットは、どのブランチからも辿れなくなり失われるおそれがあります。
        </Text>
      ) : null}
    </Shell>
  );
}

export function CherryPickDialog({
  directory,
  commit,
  branch,
  colors,
  onClose,
  onDone,
}: CommonProps & { commit: Commit; branch: string }) {
  const cherryPick = useRpc(cherryPickRpc);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => cherryPick({ directory, commit: commit.hash }),
    onSuccess(result) {
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onDone(`${commit.hash.slice(0, 7)} を ${branch} に cherry-pick しました`, "success");
      onClose();
    },
    onError: (err) => setError(String(err)),
  });

  return (
    <Shell
      title="cherry-pick"
      colors={colors}
      error={error}
      pending={mutation.isPending}
      primaryLabel="cherry-pick"
      onClose={onClose}
      onSubmit={() => {
        setError(null);
        mutation.mutate();
      }}
    >
      <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: 12 }}>
        {commitLine(commit)}
      </Text>
      <Text style={{ color: colors.foreground, fontSize: 13 }}>
        {`このコミットを現在のブランチ「${branch}」に cherry-pick します。`}
      </Text>
      <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
        未コミットの変更があるときは実行しません。コンフリクトしたときは自動で取り消し、元の状態に戻します。
      </Text>
    </Shell>
  );
}
