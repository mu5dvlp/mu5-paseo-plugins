import type { PluginClientContext } from "@getpaseo/plugin/client";
import { SettingsScreen } from "./client/SettingsScreen";
import { DEFAULT_LABEL, registerButton, unregisterButton } from "./client/buttonRegistry";
import { BindingIcon, BindingPopover } from "./client/WorkspaceButton";

// ヘッダーボタンはワークスペースごとに登録する必要がある。git-graph と同じく、
// 一覧のスナップショットと更新を購読して追加・削除する。
export default function contribute(client: PluginClientContext) {
  const removeSettings = client.addSettingsScreen({
    id: "settings",
    title: "Browser Profiles",
    icon: "Globe",
    Component: SettingsScreen,
  });
  const buttons = new Map<string, ReturnType<typeof client.addHeaderButton>>();
  let disposed = false;

  function addButton(workspaceId: string) {
    if (buttons.has(workspaceId)) return;
    const registration = client.addHeaderButton({
      id: "browser-profile",
      workspaceId,
      button: {
        title: "Chrome プロファイルを選ぶ",
        label: DEFAULT_LABEL,
        icon: BindingIcon,
        behavior: { kind: "popover", Content: BindingPopover },
      },
    });
    buttons.set(workspaceId, registration);
    registerButton(workspaceId, registration);
  }

  const workspaces = client.paseo.workspaces;
  type WorkspacePage = Awaited<ReturnType<typeof workspaces.list>>;
  let subscription: WorkspacePage["subscription"];
  let touched: Set<string> | undefined = new Set();
  const unsubscribe = workspaces.subscribe((update) => {
    if (disposed) return;
    if (update.kind === "upsert") {
      touched?.add(update.workspace.id);
      addButton(update.workspace.id);
    } else {
      touched?.add(update.id);
      buttons.get(update.id)?.remove();
      buttons.delete(update.id);
      unregisterButton(update.id);
    }
  });

  async function reconcile(page: WorkspacePage, changes: Set<string>) {
    const seen = new Set<string>();
    while (!disposed && touched === changes) {
      for (const workspace of page.entries) {
        seen.add(workspace.id);
        if (!changes.has(workspace.id)) addButton(workspace.id);
      }
      const cursor = page.pageInfo.nextCursor;
      if (!cursor) {
        for (const [id, button] of buttons) {
          if (!seen.has(id) && !changes.has(id)) {
            button.remove();
            buttons.delete(id);
            unregisterButton(id);
          }
        }
        touched = undefined;
        return;
      }
      page = await workspaces.list({ page: { limit: 100, cursor } });
    }
  }

  async function observeWorkspaces() {
    const first = await workspaces.list({ page: { limit: 100 }, subscribe: {} });
    if (disposed) {
      await first.subscription.release();
      return;
    }
    subscription = first.subscription;
    let initialChanges = touched;
    subscription.subscribe({
      snapshot(page) {
        const changes = initialChanges ?? new Set<string>();
        initialChanges = undefined;
        touched = changes;
        void reconcile(page, changes).catch((error) => {
          if (touched === changes) touched = undefined;
          console.warn("Browser Profiles header", error);
        });
      },
      update() {},
    });
  }
  void observeWorkspaces().catch((error) => {
    touched = undefined;
    if (!disposed) console.warn("Browser Profiles header", error);
  });

  return async () => {
    disposed = true;
    unsubscribe();
    for (const [id, button] of buttons) {
      button.remove();
      unregisterButton(id);
    }
    removeSettings();
    await subscription?.release();
  };
}
