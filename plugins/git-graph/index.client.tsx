import type { PluginClientContext } from "@getpaseo/plugin/client";
import { GitGraphPanel } from "./client/GitGraphPanel";

export default function contribute(client: PluginClientContext) {
  const removePanel = client.addWorkspacePanel({
    id: "git-graph",
    title: "Git グラフ",
    icon: "GitGraph",
    locations: ["workspace", "explorer"],
    Component: GitGraphPanel,
  });
  const removeCommand = client.addCommandCenterItem({
    id: "open-git-graph",
    title: "Git グラフを開く",
    icon: "GitGraph",
    context: "workspace",
    onSelect({ workspaceLayout }) {
      workspaceLayout.open({ panelId: "git-graph" });
    },
  });
  const buttons = new Map<string, ReturnType<typeof client.addHeaderButton>>();
  let disposed = false;
  function addButton(workspaceId: string) {
    if (buttons.has(workspaceId)) return;
    buttons.set(workspaceId, client.addHeaderButton({
      id: "open-git-graph",
      workspaceId,
      button: {
        title: "Git グラフを開く",
        label: "Git グラフ",
        icon: "GitGraph",
        behavior: {
          kind: "action",
          onPress() {
            client.workspaceLayout(workspaceId).open({ panelId: "git-graph" });
          },
        },
      },
    }));
  }

  const workspaces = client.paseo.workspaces;
  type WorkspacePage = Awaited<ReturnType<typeof workspaces.list>>;
  let subscription: WorkspacePage["subscription"];
  let touched: Set<string> | undefined = new Set();
  const unsubscribe = workspaces.subscribe(update => {
    if (disposed) return;
    if (update.kind === "upsert") {
      touched?.add(update.workspace.id);
      addButton(update.workspace.id);
    } else {
      touched?.add(update.id);
      buttons.get(update.id)?.remove();
      buttons.delete(update.id);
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
    // The SDK replays the first snapshot and sends a fresh one on reconnect.
    let initialChanges = touched;
    subscription.subscribe({
      snapshot(page) {
        const changes = initialChanges ?? new Set<string>();
        initialChanges = undefined;
        touched = changes;
        void reconcile(page, changes).catch(error => {
          if (touched === changes) touched = undefined;
          console.warn("Git Graph header", error);
        });
      },
      update() {}, // workspaces.subscribe handles the live updates above.
    });
  }
  void observeWorkspaces().catch(error => {
    touched = undefined;
    if (!disposed) console.warn("Git Graph header", error);
  });

  return async () => {
    disposed = true;
    unsubscribe();
    for (const button of buttons.values()) button.remove();
    removePanel();
    removeCommand();
    await subscription?.release();
  };
}
