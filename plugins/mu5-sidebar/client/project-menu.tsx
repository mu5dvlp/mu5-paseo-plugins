import { useMutation } from "@tanstack/react-query";
import { View } from "react-native";
import { useProject, useRpc, type PluginSidebarViewProps, type ProjectRef } from "@getpaseo/plugin/client";
import { Modal, useToast } from "@getpaseo/plugin/client/ui";
import { projectRevealRpc } from "../shared/project-reveal";
import { errorMessage } from "./errors";
import { MenuItem } from "./workspace-menu";

interface Props {
  theme: PluginSidebarViewProps["theme"];
  onClose: () => void;
  onSettings: (reference: ProjectRef) => void;
  onRemove: (reference: ProjectRef) => void;
}

/** Actions for one project, opened from its heading. */
export function ProjectMenu({ reference, ...props }: Props & { reference: ProjectRef | null }) {
  if (!reference) return null;
  return <Body key={reference.key} reference={reference} {...props} />;
}

function Body({ reference, theme, onClose, onSettings, onRemove }: Props & { reference: ProjectRef }) {
  const project = useProject(reference);
  const toast = useToast();
  const reveal = useRpc(projectRevealRpc);
  const run = useMutation({
    mutationFn: async () => {
      const result = await reveal({ projectId: reference.id });
      if (!result.revealed) throw new Error(result.error ?? "Finder で表示できませんでした。");
    },
    onSuccess: () => onClose(),
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <Modal title={project?.displayName ?? reference.id} open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Modal.Content>
        <View style={{ gap: 2 }}>
          <MenuItem icon="FolderOpen" title="Finder で表示" theme={theme} disabled={run.isPending} onPress={() => run.mutate()} />
          <MenuItem
            icon="Settings"
            title="プロジェクト設定"
            theme={theme}
            onPress={() => {
              onClose();
              onSettings(reference);
            }}
          />
          <View style={{ height: 1, backgroundColor: theme.colors.border, marginVertical: 6 }} />
          <MenuItem
            icon="Trash2"
            title="削除…"
            theme={theme}
            danger
            onPress={() => {
              onClose();
              onRemove(reference);
            }}
          />
        </View>
      </Modal.Content>
    </Modal>
  );
}
