import {
  type PluginWorkspacePanelProps,
  useRpc,
  useSettings,
  useWorkspace,
} from "@getpaseo/plugin/client";
import { copyText, Icon, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import {
  type BranchSelection,
  branchSettings,
  type Commit,
  DEFAULT_LIMIT,
  DEFAULT_SELECTION,
  fetchRemoteRpc,
  gitBranchesRpc,
  gitLogRpc,
  gitRemotesRpc,
  type Remote,
} from "../shared/git";
import { BranchPicker, selectionLabel } from "./BranchPicker";
import { CherryPickDialog, CheckoutBranchDialog, CreateBranchDialog, DeleteBranchDialog } from "./BranchDialogs";
import { AddRemoteDialog, RemoveRemoteDialog, RenameRemoteDialog, SetRemoteUrlDialog } from "./RemoteDialogs";
import { RemotePanel } from "./RemotePanel";
import { ContextMenu, type MenuEntry } from "./ContextMenu";
import { CreateTagDialog, DeleteTagDialog, PushTagDialog } from "./TagDialogs";
import { type GraphRow, layoutGraph } from "./layout";
import { contextMenuProps } from "./web";

const ROW_HEIGHT = 26;
const LANE_WIDTH = 14;
const LINE = 2;
const DOT = 8;
const REFRESH_MS = 10_000;
const COMMIT_RE = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/;

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

function laneColor(colors: Colors, lane: number): string {
  const palette = [
    colors.accent,
    colors.statusSuccess,
    colors.statusWarning,
    colors.statusDanger,
    colors.foregroundMuted,
  ];
  return palette[lane % palette.length]!;
}

type RefKind = "head" | "branch" | "remote" | "tag";
interface RefLabel {
  name: string;
  kind: RefKind;
  /** Full ref name for branches (refs/heads/... or refs/remotes/...); the server checks it again. */
  ref?: string;
  /** The checked-out local branch (`HEAD -> x`). */
  current?: boolean;
}

function classifyRefs(refs: string[], remotes: string[]): RefLabel[] {
  const labels: RefLabel[] = [];
  for (const ref of refs) {
    if (ref.startsWith("HEAD -> ")) {
      const name = ref.slice(8);
      labels.push({ name, kind: "head", ref: `refs/heads/${name}`, current: true });
    }
    else if (ref === "HEAD") labels.push({ name: "HEAD", kind: "head" });
    else if (ref.startsWith("tag: ")) labels.push({ name: ref.slice(5), kind: "tag" });
    else if (ref.endsWith("/HEAD")) continue;
    else if (remotes.some((remote) => ref.startsWith(`${remote}/`)))
      labels.push({ name: ref, kind: "remote", ref: `refs/remotes/${ref}` });
    else labels.push({ name: ref, kind: "branch", ref: `refs/heads/${ref}` });
  }
  return labels;
}

/** Case-insensitive match on subject, author, email, hash prefix, and ref names. */
function commitMatches(commit: Commit, needle: string): boolean {
  return (
    commit.subject.toLowerCase().includes(needle) ||
    commit.author.toLowerCase().includes(needle) ||
    commit.email.toLowerCase().includes(needle) ||
    commit.hash.startsWith(needle) ||
    commit.refs.some((ref) => ref.toLowerCase().includes(needle))
  );
}

function findMatches(rows: GraphRow[], query: string): number[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const result: number[] = [];
  rows.forEach((row, index) => {
    if (commitMatches(row.commit, needle)) result.push(index);
  });
  return result;
}

function relativeTime(timestamp: number, now: number): string {
  const seconds = Math.max(0, Math.floor(now / 1000 - timestamp));
  if (seconds < 60) return "たった今";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}分前`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}時間前`;
  if (seconds < 86400 * 30) return `${Math.floor(seconds / 86400)}日前`;
  return formatDate(timestamp);
}

function formatDate(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

const GraphCell = memo(function GraphCell({
  row,
  lanes,
  colors,
  isHead,
}: {
  row: GraphRow;
  lanes: number;
  colors: Colors;
  isHead: boolean;
}) {
  const center = (lane: number) => lane * LANE_WIDTH + LANE_WIDTH / 2;
  const half = ROW_HEIGHT / 2;
  const visible = (lane: number) => lane < lanes;
  const dotColor = laneColor(colors, row.column);
  return (
    <View style={{ width: lanes * LANE_WIDTH, height: ROW_HEIGHT, overflow: "hidden" }}>
      {row.top.filter(visible).map((lane) => (
        <View
          key={`t${lane}`}
          style={{
            position: "absolute",
            left: center(lane) - LINE / 2,
            top: 0,
            width: LINE,
            height: half + LINE / 2,
            backgroundColor: laneColor(colors, lane),
          }}
        />
      ))}
      {row.bottom.filter(visible).map((lane) => (
        <View
          key={`b${lane}`}
          style={{
            position: "absolute",
            left: center(lane) - LINE / 2,
            top: half - LINE / 2,
            width: LINE,
            height: half + LINE / 2,
            backgroundColor: laneColor(colors, lane),
          }}
        />
      ))}
      {row.links.map((link, index) => {
        const from = Math.min(link.from, link.to);
        const to = Math.max(link.from, link.to);
        return (
          <View
            key={`l${index}`}
            style={{
              position: "absolute",
              left: center(from),
              top: half - LINE / 2,
              width: (to - from) * LANE_WIDTH,
              height: LINE,
              backgroundColor: laneColor(colors, link.lane),
            }}
          />
        );
      })}
      {visible(row.column) ? (
        <View
          style={{
            position: "absolute",
            left: center(row.column) - DOT / 2 - (isHead ? 1 : 0),
            top: half - DOT / 2 - (isHead ? 1 : 0),
            width: DOT + (isHead ? 2 : 0),
            height: DOT + (isHead ? 2 : 0),
            borderRadius: DOT,
            backgroundColor: isHead ? colors.surface0 : dotColor,
            borderWidth: isHead ? 2 : 0,
            borderColor: dotColor,
          }}
        />
      ) : null}
    </View>
  );
});

const BRANCH_PILL_BG = "#ffffff";

function RefPill({ label, colors }: { label: RefLabel; colors: Colors }) {
  const tone: Record<RefKind, { bg: string; fg: string; border: string }> = {
    head: { bg: colors.accent, fg: colors.accentForeground, border: colors.accent },
    // Non-HEAD branches: green outline and text on white, so they stand out from the gray rows.
    branch: { bg: BRANCH_PILL_BG, fg: colors.statusSuccess, border: colors.statusSuccess },
    remote: { bg: BRANCH_PILL_BG, fg: colors.statusSuccess, border: colors.statusSuccess },
    tag: { bg: colors.surface1, fg: colors.statusWarning, border: colors.statusWarning },
  };
  const style = tone[label.kind];
  return (
    <View
      style={{
        paddingHorizontal: 5,
        paddingVertical: 1,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: style.border,
        backgroundColor: style.bg,
        marginRight: 4,
        flexShrink: 0,
      }}
    >
      <Text numberOfLines={1} style={{ color: style.fg, fontSize: 11 }}>
        {label.kind === "tag" ? `🏷 ${label.name}` : label.name}
      </Text>
    </View>
  );
}

interface RowProps {
  row: GraphRow;
  lanes: number;
  colors: Colors;
  compact: boolean;
  isHead: boolean;
  remotes: string[];
  selected: boolean;
  menuOpen: boolean;
  /** A search is active and this row does not match it. */
  dimmed: boolean;
  /** The row the search is currently on. */
  current: boolean;
  now: number;
  onSelect: (hash: string) => void;
  onOpenMenu: (commit: Commit, point: MenuPoint) => void;
}

interface MenuPoint {
  pageX: number;
  pageY: number;
}

const CommitRow = memo(function CommitRow({
  row,
  lanes,
  colors,
  compact,
  isHead,
  remotes,
  selected,
  menuOpen,
  dimmed,
  current,
  now,
  onSelect,
  onOpenMenu,
}: RowProps) {
  const { commit } = row;
  const labels = classifyRefs(commit.refs, remotes);
  return (
    <View style={{ opacity: dimmed ? 0.35 : 1 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`コミット ${commit.hash.slice(0, 7)} ${commit.subject}`}
        onPress={() => onSelect(commit.hash)}
        onLongPress={(event) =>
          onOpenMenu(commit, { pageX: event.nativeEvent.pageX, pageY: event.nativeEvent.pageY })
        }
        {...contextMenuProps((point) => onOpenMenu(commit, point))}
        style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => ({
          flexDirection: "row",
          alignItems: "center",
          height: ROW_HEIGHT,
          paddingLeft: current ? 6 : 8,
          paddingRight: 8,
          borderLeftWidth: current ? 2 : 0,
          borderLeftColor: colors.accent,
          backgroundColor: selected
            ? colors.surface2
            : menuOpen
              ? colors.surface1
              : pressed || hovered
              ? colors.surface1
              : "transparent",
        })}
      >
        <GraphCell row={row} lanes={lanes} colors={colors} isHead={isHead} />
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", marginLeft: 6 }}>
          {labels.map((label) => (
            <RefPill key={label.name} label={label} colors={colors} />
          ))}
          <Text
            numberOfLines={1}
            style={{ flex: 1, color: colors.foreground, fontSize: 13, fontWeight: isHead ? "600" : "400" }}
          >
            {commit.subject}
          </Text>
        </View>
        {compact ? null : (
          <Text
            numberOfLines={1}
            style={{ width: 120, marginLeft: 8, color: colors.foregroundMuted, fontSize: 12 }}
          >
            {commit.author}
          </Text>
        )}
        <Text
          numberOfLines={1}
          style={{
            width: compact ? 56 : 84,
            marginLeft: 8,
            color: colors.foregroundMuted,
            fontSize: 12,
            textAlign: "right",
          }}
        >
          {relativeTime(commit.timestamp, now)}
        </Text>
        {compact ? null : (
          <Text
            style={{
              width: 64,
              marginLeft: 8,
              color: colors.foregroundMuted,
              fontSize: 12,
              fontFamily: "monospace",
              textAlign: "right",
            }}
          >
            {commit.hash.slice(0, 7)}
          </Text>
        )}
      </Pressable>
      {selected ? <CommitDetail commit={commit} colors={colors} /> : null}
    </View>
  );
});

function CommitDetail({ commit, colors }: { commit: Commit; colors: Colors }) {
  const line = (label: string, value: string, mono = false) => (
    <View style={{ flexDirection: "row", marginBottom: 2 }}>
      <Text style={{ width: 72, color: colors.foregroundMuted, fontSize: 12 }}>{label}</Text>
      <Text
        selectable
        style={{
          flex: 1,
          color: colors.foreground,
          fontSize: 12,
          fontFamily: mono ? "monospace" : undefined,
        }}
      >
        {value}
      </Text>
    </View>
  );
  return (
    <View
      style={{
        marginHorizontal: 8,
        marginBottom: 6,
        padding: 10,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      }}
    >
      <Text selectable style={{ color: colors.foreground, fontSize: 13, marginBottom: 6 }}>
        {commit.subject}
      </Text>
      {line("コミット", commit.hash, true)}
      {line("作成者", commit.email ? `${commit.author} <${commit.email}>` : commit.author)}
      {line("日時", formatDate(commit.timestamp))}
      {line("親", commit.parents.map((parent) => parent.slice(0, 7)).join(", ") || "(なし)", true)}
      {commit.refs.length > 0 ? line("参照", commit.refs.join(", ")) : null}
    </View>
  );
}

function ToolbarButton({
  label,
  icon,
  active,
  colors,
  onPress,
}: {
  label: string;
  /** Lucide icon name; shown instead of the text, with `label` as the accessible name. */
  icon?: string;
  active?: boolean;
  colors: Colors;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: active ? colors.accent : colors.border,
        backgroundColor: active ? colors.accent : pressed ? colors.surface2 : colors.surface1,
        marginLeft: 6,
      })}
    >
      {icon ? (
        <Icon name={icon} size={14} color={active ? colors.accentForeground : colors.foreground} />
      ) : (
        <Text style={{ color: active ? colors.accentForeground : colors.foreground, fontSize: 12 }}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

function SearchBar({
  query,
  total,
  matchCount,
  position,
  hasMore,
  colors,
  compact,
  onChange,
  onStep,
  onClose,
}: {
  query: string;
  total: number;
  matchCount: number;
  position: number;
  hasMore: boolean;
  colors: Colors;
  compact: boolean;
  onChange: (text: string) => void;
  onStep: (delta: 1 | -1) => void;
  onClose: () => void;
}) {
  const icon = (name: string, label: string, onPress: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
        padding: 5,
        borderRadius: 6,
        opacity: disabled ? 0.4 : 1,
        backgroundColor: pressed || hovered ? colors.surface2 : "transparent",
      })}
    >
      <Icon name={name} size={14} color={colors.foreground} />
    </Pressable>
  );
  const searching = query.trim().length > 0;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: compact ? 10 : 14,
        paddingVertical: 6,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      }}
    >
      <TextInput
        value={query}
        onChangeText={onChange}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={hasMore ? `読み込み済み ${total} 件から検索` : "件名・作者・ハッシュ・ブランチ名"}
        placeholderTextColor={colors.foregroundMuted}
        onSubmitEditing={() => onStep(1)}
        style={{
          flex: 1,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 6,
          paddingHorizontal: 8,
          paddingVertical: 4,
          color: colors.foreground,
          backgroundColor: colors.surface0,
          fontSize: 13,
        }}
      />
      <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
        {searching ? `${matchCount === 0 ? 0 : position + 1} / ${matchCount}` : ""}
        {searching && hasMore ? `（読み込み済み ${total} 件）` : ""}
      </Text>
      {icon("ChevronUp", "前の一致", () => onStep(-1), matchCount === 0)}
      {icon("ChevronDown", "次の一致", () => onStep(1), matchCount === 0)}
      {icon("X", "検索を閉じる", onClose)}
    </View>
  );
}

/** Older versions kept an all-branches toggle in the tab state; used until a selection is saved. */
interface TabState {
  allBranches?: boolean;
}

export function GitGraphPanel({ theme, layout, workspaceId, tab }: PluginWorkspacePanelProps) {
  const colors = theme.colors;
  const directory = useWorkspace(workspaceId, (workspace) => workspace.directory);
  // Worktrees of one project share branches, so the selection is stored per project root.
  const repoKey = useWorkspace(workspaceId, (workspace) => workspace.projectRootPath || workspace.directory);
  const legacy = (tab.state ?? {}) as TabState;
  const [limit, setLimit] = useState(DEFAULT_LIMIT);
  const [selected, setSelected] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [remotesOpen, setRemotesOpen] = useState(false);
  const rootRef = useRef<View>(null);
  const [menu, setMenu] = useState<{
    commit: Commit;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [dialog, setDialog] = useState<
    | { kind: "create"; commit: Commit }
    | { kind: "delete"; name: string }
    | { kind: "push"; name: string }
    | { kind: "branch-create"; commit: Commit }
    | { kind: "branch-checkout"; ref: string; name: string; remote: boolean }
    | { kind: "branch-delete"; name: string }
    | { kind: "cherry-pick"; commit: Commit; branch: string }
    | { kind: "remote-add" }
    | { kind: "remote-remove"; name: string }
    | { kind: "remote-rename"; name: string }
    | { kind: "remote-url"; remote: Remote }
    | null
  >(null);
  const listRef = useRef<FlatList<GraphRow>>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [matchPos, setMatchPos] = useState(0);
  const queryClient = useQueryClient();
  const toast = useToast();
  const readLog = useRpc(gitLogRpc);
  const readBranches = useRpc(gitBranchesRpc);
  const readRemotes = useRpc(gitRemotesRpc);
  const fetchRemote = useRpc(fetchRemoteRpc);
  const settings = useSettings(branchSettings);
  // Show a change at once while it saves; drop it once the revision moves or the save fails.
  const [optimistic, setOptimistic] = useState<{ revision: string; selection: BranchSelection } | null>(
    null,
  );
  // Used when settings cannot be saved (load error, no repo key): the choice still applies to this tab.
  const [unsaved, setUnsaved] = useState<BranchSelection | null>(null);

  const fallbackSelection: BranchSelection =
    legacy.allBranches === false ? { mode: "head", refs: [] } : DEFAULT_SELECTION;
  const storedSelection =
    settings.status === "ready" && repoKey ? settings.values.repos[repoKey] : undefined;
  const selection: BranchSelection =
    settings.status === "ready" && optimistic && optimistic.revision === settings.revision
      ? optimistic.selection
      : settings.status === "ready" && repoKey
        ? (storedSelection ?? fallbackSelection)
        : (unsaved ?? fallbackSelection);
  const settingsSettled = settings.status !== "loading";

  const changeSelection = useCallback(
    (next: BranchSelection) => {
      setSelected(null);
      if (settings.status !== "ready" || !repoKey) {
        setUnsaved(next);
        return;
      }
      const values = { ...settings.values, repos: { ...settings.values.repos, [repoKey]: next } };
      setOptimistic({ revision: settings.revision, selection: next });
      void settings.save(values, settings.revision).then((ok) => {
        if (!ok) setOptimistic(null);
      });
    },
    [settings, repoKey],
  );

  const branchesQuery = useQuery({
    queryKey: ["git-graph-branches", directory],
    queryFn: () => readBranches({ directory: directory! }),
    enabled: Boolean(directory) && pickerOpen,
    refetchOnWindowFocus: true,
  });

  const remotesQuery = useQuery({
    queryKey: ["git-graph-remotes", directory],
    queryFn: () => readRemotes({ directory: directory! }),
    enabled: Boolean(directory) && remotesOpen,
    refetchOnWindowFocus: true,
  });

  const fetchMutation = useMutation({
    mutationFn: (name: string) => fetchRemote({ directory: directory!, name }),
    onSuccess(result, name) {
      if (result.ok) toast.show(`${name} から fetch しました`, { variant: "success" });
      else toast.show(`fetch に失敗しました: ${result.error}`, { variant: "error" });
    },
    onError: (err) => toast.show(`fetch に失敗しました: ${String(err)}`, { variant: "error" }),
    onSettled() {
      void queryClient.invalidateQueries({ queryKey: ["git-graph", directory] });
      void queryClient.invalidateQueries({ queryKey: ["git-graph-branches", directory] });
      void queryClient.invalidateQueries({ queryKey: ["git-graph-remotes", directory] });
    },
  });

  const query = useQuery({
    queryKey: ["git-graph", directory, limit, selection],
    queryFn: () => readLog({ directory: directory!, limit, selection }),
    enabled: Boolean(directory) && settingsSettled,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
  });

  const data = query.data?.ok ? query.data : null;
  const graph = useMemo(() => layoutGraph(data?.commits ?? []), [data?.commits]);
  const lanes = Math.min(graph.maxWidth, layout.compact ? 6 : 16);
  const now = query.dataUpdatedAt || Date.now();

  const matches = useMemo(
    () => (searchOpen ? findMatches(graph.rows, searchText) : []),
    [searchOpen, graph.rows, searchText],
  );
  const position = matches.length === 0 ? 0 : Math.min(matchPos, matches.length - 1);
  const currentHash = matches.length > 0 ? graph.rows[matches[position]!]?.commit.hash : undefined;
  const matchHashes = useMemo(
    () => new Set(matches.map((index) => graph.rows[index]!.commit.hash)),
    [matches, graph.rows],
  );

  // Rows have a fixed height, so getItemLayout lets scrollToIndex jump to rows that are not rendered yet.
  const goToRow = useCallback(
    (rows: GraphRow[], index: number) => {
      const row = rows[index];
      if (!row) return;
      setSelected(row.commit.hash);
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.3 });
    },
    [],
  );
  const onSearchChange = useCallback(
    (text: string) => {
      setSearchText(text);
      setMatchPos(0);
      const found = findMatches(graph.rows, text);
      if (found.length > 0) goToRow(graph.rows, found[0]!);
    },
    [graph.rows, goToRow],
  );
  const stepMatch = useCallback(
    (delta: 1 | -1) => {
      if (matches.length === 0) return;
      const next = (position + delta + matches.length) % matches.length;
      setMatchPos(next);
      goToRow(graph.rows, matches[next]!);
    },
    [matches, position, graph.rows, goToRow],
  );
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchText("");
    setMatchPos(0);
  }, []);

  useEffect(() => {
    setMenu(null);
  }, [directory]);

  const openMenu = useCallback((commit: Commit, { pageX, pageY }: MenuPoint) => {
    rootRef.current?.measureInWindow((x, y, width, height) =>
      setMenu({ commit, x: pageX - x, y: pageY - y, width, height }),
    );
  }, []);
  const closeMenu = useCallback(() => setMenu(null), []);

  const menuEntries = useMemo((): MenuEntry[] => {
    if (!menu) return [];
    const { commit } = menu;
    const short = commit.hash.slice(0, 7);
    const remotes = data?.remotes ?? [];
    const currentBranch = data?.branch ?? null;
    const canCherryPick =
      currentBranch !== null &&
      COMMIT_RE.test(commit.hash) &&
      commit.hash !== data?.head &&
      commit.parents.length < 2;
    const entries: MenuEntry[] = [
      { kind: "header", key: "commit", label: `コミット ${short}` },
      {
        kind: "item",
        key: "create-tag",
        label: "タグを作成…",
        icon: "Tag",
        onPress: () => setDialog({ kind: "create", commit }),
      },
      {
        kind: "item",
        key: "create-branch",
        label: "ブランチを作成…",
        icon: "GitBranch",
        onPress: () => setDialog({ kind: "branch-create", commit }),
      },
      ...(canCherryPick
        ? [
            {
              kind: "item" as const,
              key: "cherry-pick",
              label: "現在のブランチに cherry-pick…",
              icon: "GitCommitHorizontal",
              onPress: () => setDialog({ kind: "cherry-pick", commit, branch: currentBranch }),
            },
          ]
        : []),
      {
        kind: "item",
        key: "copy-hash",
        label: "コミットハッシュをコピー",
        icon: "Copy",
        onPress: () => {
          copyText(commit.hash).then(
            () => toast.show("コミットハッシュをコピーしました", { variant: "success" }),
            () => toast.show("コピーできませんでした", { variant: "error" }),
          );
        },
      },
    ];
    for (const label of classifyRefs(commit.refs, remotes)) {
      if (label.kind !== "tag") continue;
      const name = label.name;
      entries.push({ kind: "separator", key: `sep-${name}` }, { kind: "header", key: `tag-${name}`, label: `タグ ${name}` });
      if (remotes.length > 0) {
        entries.push({
          kind: "item",
          key: `push-${name}`,
          label: "リモートに push…",
          icon: "Upload",
          onPress: () => setDialog({ kind: "push", name }),
        });
      }
      entries.push({
        kind: "item",
        key: `delete-${name}`,
        label: "削除…",
        icon: "Trash2",
        destructive: true,
        onPress: () => setDialog({ kind: "delete", name }),
      });
    }
    const seen = new Set<string>();
    for (const label of classifyRefs(commit.refs, remotes)) {
      if (!label.ref || label.kind === "tag" || seen.has(label.ref)) continue;
      seen.add(label.ref);
      const { name, ref } = label;
      entries.push({ kind: "separator", key: `sep-${ref}` }, { kind: "header", key: `branch-${ref}`, label: `ブランチ ${name}` });
      if (!label.current) {
        entries.push({
          kind: "item",
          key: `checkout-${ref}`,
          label: "チェックアウト…",
          icon: "LogIn",
          onPress: () => setDialog({ kind: "branch-checkout", ref, name, remote: label.kind === "remote" }),
        });
      }
      if (label.kind === "branch") {
        entries.push({
          kind: "item",
          key: `delete-branch-${ref}`,
          label: "削除…",
          icon: "Trash2",
          destructive: true,
          onPress: () => setDialog({ kind: "branch-delete", name }),
        });
      }
    }
    return entries;
  }, [menu, data?.remotes, data?.branch, data?.head, toast]);

  const closeDialog = useCallback(() => setDialog(null), []);
  const onDialogDone = useCallback(
    (text: string, variant: "success" | "error") => {
      toast.show(text, { variant });
      setDialog(null);
      void queryClient.invalidateQueries({ queryKey: ["git-graph", directory] });
      void queryClient.invalidateQueries({ queryKey: ["git-graph-branches", directory] });
      void queryClient.invalidateQueries({ queryKey: ["git-graph-remotes", directory] });
    },
    [toast, queryClient, directory],
  );

  const renderDialog = (current: NonNullable<typeof dialog>) => {
    const common = { directory: directory!, colors, onClose: closeDialog, onDone: onDialogDone };
    const remotes = data?.remotes ?? [];
    switch (current.kind) {
      case "create":
        return <CreateTagDialog {...common} commit={current.commit} remotes={remotes} />;
      case "delete":
        return <DeleteTagDialog {...common} name={current.name} remotes={remotes} />;
      case "push":
        return <PushTagDialog {...common} name={current.name} remotes={remotes} />;
      case "branch-create":
        return <CreateBranchDialog {...common} commit={current.commit} />;
      case "branch-checkout":
        return (
          <CheckoutBranchDialog {...common} refName={current.ref} name={current.name} remote={current.remote} />
        );
      case "branch-delete":
        return <DeleteBranchDialog {...common} name={current.name} />;
      case "cherry-pick":
        return <CherryPickDialog {...common} commit={current.commit} branch={current.branch} />;
      case "remote-add":
        return <AddRemoteDialog {...common} />;
      case "remote-remove":
        return <RemoveRemoteDialog {...common} name={current.name} />;
      case "remote-rename":
        return <RenameRemoteDialog {...common} name={current.name} />;
      case "remote-url":
        return <SetRemoteUrlDialog {...common} remote={current.remote} />;
    }
  };

  const togglePicker = useCallback(() => {
    setPickerOpen((open) => !open);
    setRemotesOpen(false);
  }, []);
  const toggleRemotes = useCallback(() => {
    setRemotesOpen((open) => !open);
    setPickerOpen(false);
  }, []);
  const onSelect = useCallback(
    (hash: string) => setSelected((current) => (current === hash ? null : hash)),
    [],
  );

  const message = (text: string) => (
    <View style={{ padding: 24 }}>
      <Text style={{ color: colors.foregroundMuted }}>{text}</Text>
    </View>
  );

  let body;
  if (!directory) body = message("ワークスペースのディレクトリが見つかりません。");
  else if (!settingsSettled || query.isPending) body = <ActivityIndicator style={{ padding: 24 }} color={colors.accent} />;
  else if (query.isError) body = message(`読み込みに失敗しました: ${String(query.error)}`);
  else if (query.data && !query.data.ok) body = message(query.data.error);
  else if (data && data.commits.length === 0) body = message("まだコミットがありません。");
  else
    body = (
      <FlatList
        data={graph.rows}
        keyExtractor={(row) => row.commit.hash}
        ref={listRef}
        extraData={`${selected}|${lanes}|${now}|${menu?.commit.hash ?? ""}|${searchText}|${currentHash ?? ""}|${matches.length}`}
        initialNumToRender={40}
        windowSize={11}
        getItemLayout={(_, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
        onScrollToIndexFailed={({ index }) =>
          listRef.current?.scrollToOffset({ offset: ROW_HEIGHT * index, animated: true })
        }
        renderItem={({ item }) => (
          <CommitRow
            row={item}
            lanes={lanes}
            colors={colors}
            compact={layout.compact}
            isHead={item.commit.hash === data?.head}
            remotes={data?.remotes ?? []}
            selected={item.commit.hash === selected}
            menuOpen={item.commit.hash === menu?.commit.hash}
            dimmed={searchOpen && searchText.trim().length > 0 && !matchHashes.has(item.commit.hash)}
            current={item.commit.hash === currentHash}
            now={now}
            onSelect={onSelect}
            onOpenMenu={openMenu}
          />
        )}
        ListFooterComponent={
          data?.hasMore ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setLimit((value) => Math.min(value * 2, 5000))}
              style={{ padding: 12, alignItems: "center" }}
            >
              <Text style={{ color: colors.accent }}>さらに読み込む（{limit} 件表示中）</Text>
            </Pressable>
          ) : null
        }
      />
    );

  return (
    <View ref={rootRef} style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: layout.compact ? 10 : 14,
          paddingVertical: 8,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        }}
      >
        <Text numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontSize: 13 }}>
          {data ? (data.branch ?? `detached @ ${data.head?.slice(0, 7) ?? "-"}`) : " "}
          {data ? (
            <Text style={{ color: colors.foregroundMuted }}>{`  ·  ${data.commits.length} commits`}</Text>
          ) : null}
        </Text>
        {query.isFetching && !query.isPending ? (
          <ActivityIndicator size="small" color={colors.foregroundMuted} />
        ) : null}
        <ToolbarButton
          label="コミットを検索"
          icon="Search"
          active={searchOpen}
          colors={colors}
          onPress={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
        />
        <ToolbarButton
          label="リモートを管理"
          icon="Cloud"
          active={remotesOpen}
          colors={colors}
          onPress={toggleRemotes}
        />
        <ToolbarButton
          label={`${selectionLabel(selection)} ${pickerOpen ? "▴" : "▾"}`}
          active={pickerOpen}
          colors={colors}
          onPress={togglePicker}
        />
        <ToolbarButton label="更新" colors={colors} onPress={() => void query.refetch()} />
      </View>
      {searchOpen ? (
        <SearchBar
          query={searchText}
          total={graph.rows.length}
          matchCount={matches.length}
          position={position}
          hasMore={Boolean(data?.hasMore)}
          colors={colors}
          compact={layout.compact}
          onChange={onSearchChange}
          onStep={stepMatch}
          onClose={closeSearch}
        />
      ) : null}
      {pickerOpen ? (
        <BranchPicker
          selection={selection}
          branches={branchesQuery.data?.ok ? branchesQuery.data.branches : null}
          loading={branchesQuery.isFetching}
          error={
            branchesQuery.data && !branchesQuery.data.ok
              ? branchesQuery.data.error
              : branchesQuery.isError
                ? String(branchesQuery.error)
                : settings.status === "error" || settings.status === "invalid"
                  ? `設定を読み込めません: ${settings.error}`
                  : settings.saveError
          }
          colors={colors}
          compact={layout.compact}
          onChange={changeSelection}
        />
      ) : null}
      {remotesOpen ? (
        <RemotePanel
          remotes={remotesQuery.data?.ok ? remotesQuery.data.remotes : null}
          loading={remotesQuery.isFetching}
          error={
            remotesQuery.data && !remotesQuery.data.ok
              ? remotesQuery.data.error
              : remotesQuery.isError
                ? String(remotesQuery.error)
                : null
          }
          fetching={fetchMutation.isPending ? fetchMutation.variables : null}
          colors={colors}
          compact={layout.compact}
          onAdd={() => setDialog({ kind: "remote-add" })}
          onFetch={(name) => fetchMutation.mutate(name)}
          onEditUrl={(remote) => setDialog({ kind: "remote-url", remote })}
          onRename={(name) => setDialog({ kind: "remote-rename", name })}
          onRemove={(name) => setDialog({ kind: "remote-remove", name })}
        />
      ) : null}
      {data && (data.fellBackToHead || data.missingRefs.length > 0) ? (
        <Text
          style={{
            paddingHorizontal: layout.compact ? 10 : 14,
            paddingVertical: 6,
            color: colors.statusWarning,
            fontSize: 12,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
          }}
        >
          {data.fellBackToHead
            ? "選択したブランチが見つからないため HEAD を表示しています。"
            : `見つからないブランチを除外しました: ${data.missingRefs
                .map((ref) => ref.replace(/^refs\/(heads|remotes)\//, ""))
                .join(", ")}`}
        </Text>
      ) : null}
      {body}
      {menu ? (
        <ContextMenu
          anchor={{ x: menu.x, y: menu.y }}
          bounds={{ width: menu.width, height: menu.height }}
          entries={menuEntries}
          colors={colors}
          onClose={closeMenu}
        />
      ) : null}
      {dialog && directory ? renderDialog(dialog) : null}
    </View>
  );
}
