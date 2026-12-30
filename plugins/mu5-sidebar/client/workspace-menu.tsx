import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  usePaseo,
  useWorkspace,
  useWorkspaces,
  type PluginSidebarViewProps,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { copyText, Icon, Modal, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useChatTitle } from "./chat-title";
import { errorMessage } from "./errors";
import {
  BRANCH_PULL_REQUEST_METADATA_KEY,
  MAX_LINKED_PULL_REQUESTS,
  PULL_REQUESTS_METADATA_KEY,
  PULL_REQUEST_ICONS,
  parsePullRequestInput,
  readBranchPullRequestEnabled,
  readLinkedPullRequests,
  useBranchPullRequest,
  usePullRequestSuggestions,
} from "./pull-request";

type Theme = PluginSidebarViewProps["theme"];
type Page = "main" | "rename" | "labels" | "pullRequests" | "git" | "archive";

export function MenuItem({
  icon,
  title,
  theme,
  onPress,
  danger,
  disabled,
}: {
  icon: string;
  title: string;
  theme: Theme;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  const color = danger ? theme.colors.statusDanger : theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        minHeight: 36,
        paddingHorizontal: 10,
        borderRadius: 6,
        opacity: disabled ? 0.5 : 1,
        backgroundColor: pressed || hovered ? theme.colors.surface2 : undefined,
      })}
    >
      <Icon name={icon} size={15} color={danger ? color : theme.colors.foregroundMuted} />
      <Text style={{ color, fontSize: 13 }}>{title}</Text>
    </Pressable>
  );
}

export function Button({
  title,
  theme,
  onPress,
  primary,
  danger,
  disabled,
}: {
  title: string;
  theme: Theme;
  onPress: () => void;
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  const background = danger ? theme.colors.statusDanger : primary ? theme.colors.accent : theme.colors.surface2;
  const color = danger || primary ? theme.colors.accentForeground : theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled}
      onPress={onPress}
      style={{
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 6,
        backgroundColor: background,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color, fontSize: 13, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
}

/** Actions for one workspace, like the default sidebar's workspace menu. */
export function WorkspaceMenu({
  reference,
  theme,
  onClose,
}: {
  reference: WorkspaceRef | null;
  theme: Theme;
  onClose: () => void;
}) {
  const [page, setPage] = useState<Page>("main");
  useEffect(() => setPage("main"), [reference?.key]);
  if (!reference) return null;
  return (
    <MenuBody key={reference.key} reference={reference} theme={theme} onClose={onClose} page={page} setPage={setPage} />
  );
}

function MenuBody({
  reference,
  theme,
  onClose,
  page,
  setPage,
}: {
  reference: WorkspaceRef;
  theme: Theme;
  onClose: () => void;
  page: Page;
  setPage: (page: Page) => void;
}) {
  const workspace = useWorkspace(reference);
  const chatTitle = useChatTitle(reference);
  const paseo = usePaseo();
  const toast = useToast();
  const handle = useMemo(() => paseo.workspaces.ref(reference), [paseo, reference]);
  const defaultName = workspace ? (chatTitle ?? workspace.name) : "";
  const title = workspace ? (workspace.title ?? defaultName) : "";
  const [name, setName] = useState(title);
  const [newLabel, setNewLabel] = useState("");
  const [prInput, setPrInput] = useState("");
  const [prError, setPrError] = useState<string | null>(null);
  const linkedPullRequests = useMemo(() => readLinkedPullRequests(workspace?.metadata), [workspace?.metadata]);
  const branchPullRequestEnabled = readBranchPullRequestEnabled(workspace?.metadata);
  const { pullRequest: branchPullRequest } = useBranchPullRequest(
    workspace ?? null,
    page === "pullRequests",
  );
  // The PR shown through the branch match is not suggested again; it is unlinked via the switch.
  const shownBranchPullRequest =
    branchPullRequestEnabled && branchPullRequest && !linkedPullRequests.includes(branchPullRequest.number)
      ? branchPullRequest
      : null;
  const excludedPullRequests = useMemo(
    () => (shownBranchPullRequest ? [...linkedPullRequests, shownBranchPullRequest.number] : linkedPullRequests),
    [linkedPullRequests, shownBranchPullRequest],
  );
  // URLs are not filtered on: they name one PR already.
  const prFilter = /^https?:/.test(prInput.trim()) ? "" : prInput;
  const { suggestions: prSuggestions, loading: prSuggestionsLoading } = usePullRequestSuggestions(
    workspace ?? null,
    excludedPullRequests,
    prFilter,
    page === "pullRequests",
  );
  const labelGroups = useWorkspaces({ hosts: [reference.hostId], groupBy: (item) => item.labels });
  const knownLabels = useMemo(() => {
    const all = new Set(labelGroups.map((group) => group.key));
    for (const label of workspace?.labels ?? []) all.add(label);
    return Array.from(all).sort((a, b) => a.localeCompare(b));
  }, [labelGroups, workspace?.labels]);

  const run = useMutation({
    mutationFn: async (action: () => Promise<unknown>) => action(),
    onError: (error) => toast.error(errorMessage(error)),
  });

  // Close if the workspace disappears (archived elsewhere).
  useEffect(() => {
    if (workspace === null) onClose();
  }, [workspace, onClose]);
  if (!workspace) return null;

  const muted = { color: theme.colors.foregroundMuted, fontSize: 12 };
  const input = {
    color: theme.colors.foreground,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    backgroundColor: theme.colors.surface1,
  };

  const copy = (text: string, done: string) =>
    run.mutate(async () => {
      await copyText(text);
      toast.show(done, { variant: "success" });
      onClose();
    });

  const rename = () =>
    run.mutate(async () => {
      const next = name.trim();
      await handle.setTitle(next ? next : null);
      onClose();
    });

  const toggleLabel = (label: string, assigned: boolean) =>
    run.mutate(() => handle.setLabel(label, { assigned }));

  const addLabel = () => {
    const label = newLabel.trim();
    if (!label) return;
    run.mutate(async () => {
      await handle.setLabel(label, { assigned: true });
      setNewLabel("");
    });
  };

  const writePullRequests = (numbers: number[]) =>
    handle.setMetadata({ [PULL_REQUESTS_METADATA_KEY]: numbers.length > 0 ? numbers : null });

  const linkPullRequest = () => {
    const number = parsePullRequestInput(prInput);
    if (number === null) {
      setPrError("Enter a PR number (123, #123) or a GitHub PR URL.");
      return;
    }
    linkPullRequestNumber(number);
  };

  const linkPullRequestNumber = (number: number) => {
    setPrError(null);
    if (linkedPullRequests.includes(number)) {
      setPrInput("");
      return;
    }
    if (linkedPullRequests.length >= MAX_LINKED_PULL_REQUESTS) {
      setPrError(`You can link up to ${MAX_LINKED_PULL_REQUESTS} pull requests.`);
      return;
    }
    run.mutate(async () => {
      await writePullRequests([...linkedPullRequests, number]);
      setPrInput("");
    });
  };

  const setBranchPullRequest = (enabled: boolean) =>
    run.mutate(() => handle.setMetadata({ [BRANCH_PULL_REQUEST_METADATA_KEY]: enabled ? null : false }));

  const unlinkPullRequest = (number: number) =>
    run.mutate(() => writePullRequests(linkedPullRequests.filter((n) => n !== number)));

  const archive = () =>
    run.mutate(async () => {
      await handle.archive();
      toast.show(`Archived ${title}`, { variant: "success" });
      onClose();
    });

  let body;
  if (page === "rename") {
    body = (
      <View style={{ gap: 12 }}>
        <TextInput
          value={name}
          onChangeText={setName}
          onSubmitEditing={rename}
          autoFocus
          selectTextOnFocus
          placeholder={defaultName}
          placeholderTextColor={theme.colors.foregroundMuted}
          accessibilityLabel="Workspace name"
          style={input}
        />
        <Text style={muted}>Leave empty to use the default name ({defaultName}).</Text>
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
          <Button title="Back" theme={theme} onPress={() => setPage("main")} />
          <Button title="Save" theme={theme} primary disabled={run.isPending} onPress={rename} />
        </View>
      </View>
    );
  } else if (page === "labels") {
    body = (
      <View style={{ gap: 8 }}>
        {knownLabels.length === 0 ? <Text style={muted}>No labels yet.</Text> : null}
        {knownLabels.map((label) => {
          const assigned = workspace.labels.includes(label);
          return (
            <MenuItem
              key={label}
              icon={assigned ? "SquareCheck" : "Square"}
              title={label}
              theme={theme}
              disabled={run.isPending}
              onPress={() => toggleLabel(label, !assigned)}
            />
          );
        })}
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <TextInput
            value={newLabel}
            onChangeText={setNewLabel}
            onSubmitEditing={addLabel}
            placeholder="New label"
            placeholderTextColor={theme.colors.foregroundMuted}
            accessibilityLabel="New label"
            style={[input, { flex: 1 }]}
          />
          <Button title="Add" theme={theme} primary disabled={run.isPending || !newLabel.trim()} onPress={addLabel} />
        </View>
        <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
          <Button title="Done" theme={theme} onPress={onClose} />
        </View>
      </View>
    );
  } else if (page === "pullRequests") {
    body = (
      <View style={{ gap: 8 }}>
        <TextInput
          value={prInput}
          onChangeText={(text) => {
            setPrInput(text);
            setPrError(null);
          }}
          onSubmitEditing={linkPullRequest}
          autoFocus
          placeholder="123, #123 or https://github.com/owner/repo/pull/123"
          placeholderTextColor={theme.colors.foregroundMuted}
          accessibilityLabel="Pull request"
          style={input}
        />
        {prError ? <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>{prError}</Text> : null}
        <Text style={muted}>The number is looked up in this project's GitHub repository.</Text>
        {prSuggestionsLoading ? <Text style={muted}>Loading recent pull requests…</Text> : null}
        {prSuggestions.map((pr) => (
          <MenuItem
            key={`suggest-${pr.number}`}
            icon={PULL_REQUEST_ICONS[pr.state]}
            title={`#${pr.number} ${pr.title}`}
            theme={theme}
            disabled={run.isPending}
            onPress={() => linkPullRequestNumber(pr.number)}
          />
        ))}
        {shownBranchPullRequest ? (
          <MenuItem
            icon="Unlink"
            title={`#${shownBranchPullRequest.number} の関連づけを解除（ブランチ）`}
            theme={theme}
            disabled={run.isPending}
            onPress={() => setBranchPullRequest(false)}
          />
        ) : null}
        {!branchPullRequestEnabled && workspace?.branch ? (
          <MenuItem
            icon="GitBranch"
            title={`ブランチ（${workspace.branch}）の PR を自動で関連づける`}
            theme={theme}
            disabled={run.isPending}
            onPress={() => setBranchPullRequest(true)}
          />
        ) : null}
        {linkedPullRequests.map((number) => (
          <MenuItem
            key={number}
            icon="Unlink"
            title={`#${number} の関連づけを解除`}
            theme={theme}
            disabled={run.isPending}
            onPress={() => unlinkPullRequest(number)}
          />
        ))}
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
          <Button title="Back" theme={theme} onPress={() => setPage("git")} />
          <Button title="Link" theme={theme} primary disabled={run.isPending || !prInput.trim()} onPress={linkPullRequest} />
        </View>
      </View>
    );
  } else if (page === "git") {
    body = (
      <View style={{ gap: 2 }}>
        {workspace.branch ? <Text style={{ ...muted, marginBottom: 4 }}>{workspace.branch}</Text> : null}
        {workspace.branch ? (
          <MenuItem
            icon="Copy"
            title="Copy branch name"
            theme={theme}
            onPress={() => copy(workspace.branch!, "Branch name copied")}
          />
        ) : null}
        <MenuItem icon="GitPullRequest" title="PR を関連づける…" theme={theme} onPress={() => setPage("pullRequests")} />
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
          <Button title="Back" theme={theme} onPress={() => setPage("main")} />
        </View>
      </View>
    );
  } else if (page === "archive") {
    body = (
      <View style={{ gap: 12 }}>
        <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>
          Archive “{title}”? Its agents and terminals stop
          {workspace.kind === "worktree" ? ", and the worktree is removed" : ""}.
        </Text>
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
          <Button title="Cancel" theme={theme} onPress={() => setPage("main")} />
          <Button title="Archive" theme={theme} danger disabled={run.isPending} onPress={archive} />
        </View>
      </View>
    );
  } else {
    const pinned = !!workspace.pinnedAt;
    body = (
      <View style={{ gap: 2 }}>
        <MenuItem icon="Pencil" title="Rename" theme={theme} onPress={() => setPage("rename")} />
        <MenuItem
          icon={pinned ? "PinOff" : "Pin"}
          title={pinned ? "Unpin" : "Pin"}
          theme={theme}
          disabled={run.isPending}
          onPress={() =>
            run.mutate(async () => {
              await handle.setPinned(!pinned);
              onClose();
            })
          }
        />
        <MenuItem icon="Tag" title="Labels…" theme={theme} onPress={() => setPage("labels")} />
        <MenuItem icon="GitBranch" title="Git…" theme={theme} onPress={() => setPage("git")} />
        <MenuItem icon="Copy" title="Copy path" theme={theme} onPress={() => copy(workspace.directory, "Path copied")} />
        <View style={{ height: 1, backgroundColor: theme.colors.border, marginVertical: 6 }} />
        <MenuItem icon="Archive" title="Archive…" theme={theme} danger onPress={() => setPage("archive")} />
      </View>
    );
  }

  const pageTitle =
    page === "rename" ? "Rename workspace" : page === "labels" ? "Labels" : page === "pullRequests" ? "Link pull request" : page === "git" ? "Git" : page === "archive" ? "Archive workspace" : title;

  return (
    <Modal title={pageTitle} open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Modal.Content>{body}</Modal.Content>
    </Modal>
  );
}
