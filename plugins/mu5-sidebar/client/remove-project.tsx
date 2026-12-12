import { useMutation } from "@tanstack/react-query";
import { Text, View } from "react-native";
import { useProject, useRpc, type PluginSidebarViewProps, type ProjectRef } from "@getpaseo/plugin/client";
import { Modal, useToast } from "@getpaseo/plugin/client/ui";
import { projectRemoveRpc } from "../shared/project-remove";
import { errorMessage } from "./errors";
import { Button } from "./workspace-menu";

/** Confirm dialog for removing a project from Paseo (files on disk are untouched). */
export function RemoveProjectDialog({
  reference,
  theme,
  onClose,
  onRemoved,
}: {
  reference: ProjectRef | null;
  theme: PluginSidebarViewProps["theme"];
  onClose: () => void;
  onRemoved: (reference: ProjectRef) => void;
}) {
  if (!reference) return null;
  return <Body key={reference.key} reference={reference} theme={theme} onClose={onClose} onRemoved={onRemoved} />;
}

function Body({
  reference,
  theme,
  onClose,
  onRemoved,
}: {
  reference: ProjectRef;
  theme: PluginSidebarViewProps["theme"];
  onClose: () => void;
  onRemoved: (reference: ProjectRef) => void;
}) {
  const project = useProject(reference);
  const toast = useToast();
  const remove = useRpc(projectRemoveRpc);
  const name = project?.displayName ?? reference.id;
  const run = useMutation({
    mutationFn: async () => {
      const result = await remove({ projectId: reference.id });
      if (!result.removed) throw new Error(result.error ?? "削除できませんでした。");
    },
    onSuccess: () => {
      toast.show(`「${name}」を削除しました`, { variant: "success" });
      onRemoved(reference);
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <Modal title="プロジェクトを削除" open onOpenChange={(open) => (open || run.isPending ? undefined : onClose())}>
      <Modal.Content>
        <View style={{ gap: 12 }}>
          <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>
            「{name}」を Paseo から削除しますか？ ワークスペースも一覧から消えます。ディスク上のファイルは変更されません。
          </Text>
          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
            <Button title="キャンセル" theme={theme} disabled={run.isPending} onPress={onClose} />
            <Button title="削除" theme={theme} danger disabled={run.isPending} onPress={() => run.mutate()} />
          </View>
        </View>
      </Modal.Content>
    </Modal>
  );
}
