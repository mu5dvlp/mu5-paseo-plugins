import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, View, type GestureResponderHandlers } from "react-native";
import {
  useProject,
  useProjects,
  useSettings,
  useWorkspace,
  useWorkspaces,
  type PluginSidebarViewProps,
  type ProjectRef,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { BASE_FONT_SIZE, sidebarOptions } from "../shared/options";
import { FOLLOW_UP_GROUP, layoutPreferences, PINNED_GROUP } from "../shared/preferences";
import { useChatTitle } from "./chat-title";
import { FollowUpSessions } from "./follow-up-sessions";
import { PullRequestLine, useWorkspacePullRequests } from "./pull-request";
import { ProjectIcon } from "./project-icon";
import { ProjectMenu } from "./project-menu";
import { scaled } from "./text-scale";
import { useQuickWorkspace } from "./quick-workspace";
import { StatusIndicator } from "./status-indicator";
import { RemoveProjectDialog } from "./remove-project";
import { openAppRoute, projectSettingsRoute } from "./web";
import { useWaitingWorkspaces, type WorkspaceActivity } from "./workspace-activity";
import { WorkspaceMenu } from "./workspace-menu";
import { applyOrder, mergeOrder, Reorderable, type DragHandle } from "./reorderable";

/** Indent of workspace rows relative to their project heading. */
const WORKSPACE_INDENT = 28;
/** Extra indent per level of workspaces nested under the workspace that created them. */
const CHILD_INDENT = 14;
const ROW_PADDING = 12;
const GRIP_WIDTH = 14;
/** Shared slot for the trash button and the collapsed workspace count; fits a 3-digit count. */
const ACTION_SLOT_WIDTH = 20;
/** Collapse chevron, sized to read like the 12px heading text. */
const CHEVRON_SIZE = 14;

type ViewProps = PluginSidebarViewProps;

/** react-native-web style keys that the native style types do not declare. */
const WEB_GRIP_STYLE = (Platform.OS === "web" ? { cursor: "grab", userSelect: "none", touchAction: "none" } : {}) as object;

interface Prefs {
  collapsed: readonly string[];
  projectOrder: readonly string[];
  workspaceOrder: Readonly<Record<string, readonly string[]>>;
  hidden: readonly string[];
}

interface PrefsApi {
  prefs: Prefs;
  showHideButton: boolean;
  showPullRequests: boolean;
  /** `numberOfLines` per kind of text: 1 truncates with an ellipsis, undefined wraps. */
  projectNameLines: 1 | undefined;
  workspaceNameLines: 1 | undefined;
  branchLines: 1 | undefined;
  pullRequestTitleLines: 1 | undefined;
  /** Multiplier for every text size in the view; wrap sizes with `scaled(textScale, n)`. */
  textScale: number;
  childMode: "tree" | "hide" | "flat";
  /** Workspaces with work going on, for the status spinner. */
  activity: WorkspaceActivity;
  /** Whether a workspace belongs under its parent (nested or left out) instead of being a top-level row. */
  isChild(item: PluginWorkspaceSnapshot): boolean;
  toggleCollapsed(key: string): void;
  saveProjectOrder(keys: string[]): void;
  saveWorkspaceOrder(group: string, keys: string[]): void;
  setHidden(key: string, hidden: boolean): void;
  setDragging(dragging: boolean): void;
  openMenu(reference: WorkspaceRef): void;
  openProjectMenu(reference: ProjectRef): void;
  openRemove(reference: ProjectRef): void;
  forgetProject(key: string): void;
}

const EMPTY_PREFS: Prefs = { collapsed: [], projectOrder: [], workspaceOrder: {}, hidden: [] };
const PrefsContext = createContext<PrefsApi | null>(null);

function usePrefs(): PrefsApi {
  const api = useContext(PrefsContext);
  if (!api) throw new Error("PrefsContext missing");
  return api;
}

function visible(item: PluginWorkspaceSnapshot): boolean {
  return !item.background && !item.archivingAt;
}

function sortWorkspaces(a: PluginWorkspaceSnapshot, b: PluginWorkspaceSnapshot): number {
  // Most recently prompted first, then by name. Used for workspaces without a manual position.
  const ta = a.lastPromptAt ?? a.createdAt ?? "";
  const tb = b.lastPromptAt ?? b.createdAt ?? "";
  if (ta !== tb) return ta < tb ? 1 : -1;
  return (a.title ?? a.name).localeCompare(b.title ?? b.name);
}

/** Drag grip. Shown on hover (desktop) or always (touch layouts), and while dragging. */
function Grip({
  handlers,
  shown,
  view,
  left,
  label,
}: {
  handlers: GestureResponderHandlers;
  shown: boolean;
  view: ViewProps;
  left: number;
  label: string;
}) {
  return (
    <View
      {...handlers}
      accessibilityLabel={label}
      accessibilityHint="Drag to reorder"
      style={{
        position: "absolute",
        left,
        top: 0,
        bottom: 0,
        width: GRIP_WIDTH,
        alignItems: "center",
        justifyContent: "center",
        opacity: shown ? 1 : 0,
        zIndex: 2,
        ...WEB_GRIP_STYLE,
      }}
    >
      <Icon name="GripVertical" size={12} color={view.theme.colors.foregroundMuted} />
    </View>
  );
}

/** Workspaces to nest under `parent`; empty unless they are shown as a tree. */
function useChildWorkspaces(parent: WorkspaceRef): readonly WorkspaceRef[] {
  const { isChild, childMode } = usePrefs();
  return useWorkspaces({
    where: (item) =>
      childMode === "tree" && item.parentWorkspace?.key === parent.key && isChild(item) && visible(item),
    orderBy: sortWorkspaces,
  });
}

function WorkspaceRow({
  reference,
  view,
  indent,
  handle,
}: {
  reference: WorkspaceRef;
  view: ViewProps;
  indent: number;
  handle: DragHandle;
}) {
  const workspace = useWorkspace(reference);
  const chatTitle = useChatTitle(reference);
  const { prefs, toggleCollapsed, openMenu, workspaceNameLines, branchLines, pullRequestTitleLines, showPullRequests, textScale, activity } =
    usePrefs();
  const children = useChildWorkspaces(reference);
  const childrenCollapsed = prefs.collapsed.includes(reference.key);
  const pullRequests = useWorkspacePullRequests(workspace, showPullRequests);
  const [hovered, setHovered] = useState(false);
  const onMenu = useCallback(() => openMenu(reference), [openMenu, reference]);
  // Right-click on web/desktop. react-native-web forwards onContextMenu; native types omit it.
  const contextMenu = useMemo(
    () =>
      (Platform.OS === "web"
        ? {
            onContextMenu: (event: { preventDefault(): void }) => {
              event.preventDefault();
              onMenu();
            },
          }
        : {}) as object,
    [onMenu],
  );
  const open = useCallback(() => view.navigation.openWorkspace(reference), [view.navigation, reference]);
  const active = view.active.workspace?.key === reference.key;
  const styles = useMemo(
    () => ({
      row: {
        minHeight: 28,
        paddingLeft: ROW_PADDING + indent,
        paddingRight: ROW_PADDING,
        paddingVertical: 4,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        borderRadius: 6,
        marginHorizontal: 4,
        backgroundColor: active || handle.dragging ? view.theme.colors.surface2 : undefined,
      },
      body: { flex: 1, minWidth: 0 },
      title: { color: view.theme.colors.foreground, fontSize: scaled(textScale, 12), lineHeight: scaled(textScale, 16) },
      detail: { color: view.theme.colors.foregroundMuted, fontSize: scaled(textScale, 11), lineHeight: scaled(textScale, 14) },
    }),
    [view.theme, indent, active, handle.dragging, textScale],
  );
  if (!workspace) return null;
  const title = workspace.title ?? chatTitle ?? workspace.name;
  const detail =
    workspace.indicatorLabel && workspace.indicator !== "done"
      ? workspace.indicatorLabel
      : workspace.branch && workspace.branch !== title
        ? workspace.branch
        : null;
  const hasChildren = children.length > 0;
  // Left edge of the slot just before the status dot: the chevron's, or the grip's on rows without children.
  const slotLeft = ROW_PADDING + indent - GRIP_WIDTH - 2;
  const row = (
    <View onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${title}`}
        accessibilityState={{ selected: active }}
        onPress={open}
        onLongPress={onMenu}
        {...contextMenu}
        style={styles.row}
      >
        <StatusIndicator
          indicator={workspace.indicator}
          ownRunning={activity.running.has(reference.key)}
          waiting={activity.waiting.has(reference.key)}
          theme={view.theme}
        />
        <View style={styles.body}>
          <Text numberOfLines={workspaceNameLines} style={styles.title}>
            {title}
          </Text>
          {detail ? (
            <Text numberOfLines={branchLines} style={styles.detail}>
              {detail}
            </Text>
          ) : null}
          {pullRequests.map((pullRequest) => (
            <PullRequestLine
              key={pullRequest.number}
              pullRequest={pullRequest}
              theme={view.theme}
              numberOfLines={pullRequestTitleLines}
              textScale={textScale}
            />
          ))}
        </View>
        {workspace.diffStat && (workspace.diffStat.additions || workspace.diffStat.deletions) ? (
          <Text style={styles.detail}>
            <Text style={{ color: view.theme.colors.statusSuccess }}>+{workspace.diffStat.additions}</Text>{" "}
            <Text style={{ color: view.theme.colors.statusDanger }}>-{workspace.diffStat.deletions}</Text>
          </Text>
        ) : null}
        {hasChildren && childrenCollapsed ? <Text style={styles.detail}>{children.length}</Text> : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Actions for ${title}`}
          onPress={onMenu}
          hitSlop={6}
          style={{ paddingHorizontal: 2 }}
        >
          <Icon name="Ellipsis" size={14} color={view.theme.colors.foregroundMuted} />
        </Pressable>
      </Pressable>
      <Grip
        handlers={handle.handlers}
        shown={hovered || handle.dragging || view.layout.compact}
        view={view}
        left={hasChildren ? Math.max(0, slotLeft - (GRIP_WIDTH - 2)) : Math.max(4, slotLeft)}
        label={`Reorder ${title}`}
      />
      {hasChildren ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${childrenCollapsed ? "Expand" : "Collapse"} workspaces under ${title}`}
          accessibilityState={{ expanded: !childrenCollapsed }}
          onPress={() => toggleCollapsed(reference.key)}
          style={{
            position: "absolute",
            left: slotLeft,
            top: 0,
            bottom: 0,
            width: GRIP_WIDTH,
            alignItems: "center",
            justifyContent: "center",
            zIndex: 3,
          }}
        >
          <Icon name={childrenCollapsed ? "ChevronRight" : "ChevronDown"} size={12} color={view.theme.colors.foregroundMuted} />
        </Pressable>
      ) : null}
    </View>
  );
  // Children sit outside the row's hover wrapper (and grip), but inside the Reorderable item so they move with it.
  return (
    <View>
      {row}
      {hasChildren && !childrenCollapsed ? (
        <WorkspaceList group={reference.key} workspaces={children} view={view} indent={indent + CHILD_INDENT} />
      ) : null}
    </View>
  );
}

/** Workspaces of one group (a project, pinned, or the children of a workspace), in manual order. */
function WorkspaceList({
  group,
  workspaces,
  view,
  indent,
}: {
  group: string;
  workspaces: readonly WorkspaceRef[];
  view: ViewProps;
  indent: number;
}) {
  const { prefs, saveWorkspaceOrder, setDragging } = usePrefs();
  const saved = prefs.workspaceOrder[group] ?? [];
  const ordered = useMemo(() => applyOrder(workspaces, saved, true), [workspaces, saved]);
  const onReorder = useCallback((keys: string[]) => saveWorkspaceOrder(group, keys), [saveWorkspaceOrder, group]);
  return (
    <Reorderable
      items={ordered}
      onReorder={onReorder}
      onDragChange={setDragging}
      renderItem={(reference, _index, handle) => (
        <WorkspaceRow reference={reference} view={view} indent={indent} handle={handle} />
      )}
    />
  );
}

function Divider({ view }: { view: ViewProps }) {
  return (
    <View
      style={{
        height: 1,
        backgroundColor: view.theme.colors.border,
        marginHorizontal: ROW_PADDING,
        marginVertical: 6,
      }}
    />
  );
}

function openProjectSettings(view: ViewProps, reference: ProjectRef): void {
  void openAppRoute(projectSettingsRoute(reference.hostId, reference.id));
  view.dismiss();
}

function ProjectSection({
  reference,
  view,
  first,
  handle,
}: {
  reference: ProjectRef;
  view: ViewProps;
  first: boolean;
  handle: DragHandle;
}) {
  const {
    prefs,
    showHideButton,
    projectNameLines,
    toggleCollapsed,
    setHidden,
    openProjectMenu,
    openRemove,
    textScale,
    isChild,
  } = usePrefs();
  const collapsed = prefs.collapsed.includes(reference.key);
  const [hovered, setHovered] = useState(false);
  const project = useProject(reference);
  const workspaces = useWorkspaces({
    where: (item) => item.project.key === reference.key && !item.pinnedAt && visible(item) && !isChild(item),
    orderBy: sortWorkspaces,
  });
  const onToggle = useCallback(() => toggleCollapsed(reference.key), [toggleCollapsed, reference.key]);
  const { create, creating } = useQuickWorkspace(reference, view.navigation);
  const onNewScreen = useCallback(() => view.navigation.openProject(reference), [view.navigation, reference]);
  // Right-click on web/desktop opens the New workspace screen; long press does it elsewhere.
  const newContextMenu = useMemo(
    () =>
      (Platform.OS === "web"
        ? {
            onContextMenu: (event: { preventDefault(): void }) => {
              event.preventDefault();
              onNewScreen();
            },
          }
        : {}) as object,
    [onNewScreen],
  );
  const onProjectMenu = useCallback(() => openProjectMenu(reference), [openProjectMenu, reference]);
  // Right-click on the name opens the project menu (long press elsewhere). The + keeps its own.
  const projectContextMenu = useMemo(
    () =>
      (Platform.OS === "web"
        ? {
            onContextMenu: (event: { preventDefault(): void }) => {
              event.preventDefault();
              onProjectMenu();
            },
          }
        : {}) as object,
    [onProjectMenu],
  );
  const onRemove = useCallback(() => openRemove(reference), [openRemove, reference]);
  const actionsShown = hovered || view.layout.compact;
  const onHide = useCallback(() => setHidden(reference.key, true), [setHidden, reference.key]);
  const onSettings = useCallback(() => openProjectSettings(view, reference), [view, reference]);
  const styles = useMemo(
    () => ({
      heading: {
        minHeight: 28,
        paddingHorizontal: ROW_PADDING,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        borderRadius: 6,
        marginHorizontal: 4,
        backgroundColor: handle.dragging ? view.theme.colors.surface2 : undefined,
      },
      name: {
        flex: 1,
        color: view.theme.colors.foreground,
        fontSize: scaled(textScale, 12),
        fontWeight: "600" as const,
      },
      count: { color: view.theme.colors.foregroundMuted, fontSize: scaled(textScale, 11) },
      slot: { width: ACTION_SLOT_WIDTH, alignItems: "center" as const, justifyContent: "center" as const },
      plus: { color: view.theme.colors.foregroundMuted, fontSize: scaled(textScale, 16) },
      plusBox: { width: 18, height: 20, alignItems: "center" as const, justifyContent: "center" as const },
    }),
    [view.theme, handle.dragging, textScale],
  );
  if (!project) return null;
  return (
    <View style={{ backgroundColor: handle.dragging ? view.theme.colors.surface1 : undefined }}>
      {first ? null : <Divider view={view} />}
      <View
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        style={styles.heading}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${collapsed ? "Expand" : "Collapse"} ${project.displayName}`}
          onPress={onToggle}
          onLongPress={onProjectMenu}
          {...projectContextMenu}
          style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28 }}
        >
          <Icon name={collapsed ? "ChevronRight" : "ChevronDown"} size={CHEVRON_SIZE} color={view.theme.colors.foregroundMuted} />
          <ProjectIcon project={project} theme={view.theme} textScale={textScale} />
          <Text numberOfLines={projectNameLines} style={styles.name}>
            {project.displayName}
          </Text>
        </Pressable>
        {/* Hover buttons keep their width while hidden so a wrapped name does not reflow on hover. */}
        {showHideButton ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Hide ${project.displayName}`}
            accessibilityElementsHidden={!actionsShown}
            importantForAccessibility={actionsShown ? "auto" : "no-hide-descendants"}
            disabled={!actionsShown}
            onPress={onHide}
            hitSlop={6}
            style={{ paddingHorizontal: 2, opacity: actionsShown ? 1 : 0 }}
          >
            <Icon name="EyeOff" size={13} color={view.theme.colors.foregroundMuted} />
          </Pressable>
        ) : null}
        {/* One slot: the trash button on hover (or touch layouts), otherwise the collapsed workspace count. */}
        <View style={styles.slot}>
          {actionsShown ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${project.displayName}`}
              onPress={onRemove}
              hitSlop={6}
            >
              <Icon name="Trash2" size={13} color={view.theme.colors.statusDanger} />
            </Pressable>
          ) : collapsed && workspaces.length ? (
            <Text numberOfLines={1} style={styles.count}>
              {workspaces.length}
            </Text>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Settings for ${project.displayName}`}
          onPress={onSettings}
          hitSlop={6}
          style={{ paddingHorizontal: 2 }}
        >
          <Icon name="Settings" size={13} color={view.theme.colors.foregroundMuted} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`New workspace in ${project.displayName}`}
          accessibilityHint="Creates a workspace in the project directory. Long press or right-click for the New workspace screen."
          accessibilityState={{ busy: creating, disabled: creating }}
          disabled={creating}
          onPress={create}
          onLongPress={onNewScreen}
          {...newContextMenu}
          hitSlop={6}
        >
          {/* Same box as the + so the heading does not shift while creating. */}
          <View style={styles.plusBox}>
            {creating ? (
              <ActivityIndicator size="small" color={view.theme.colors.foregroundMuted} />
            ) : (
              <Text style={styles.plus}>+</Text>
            )}
          </View>
        </Pressable>
        <Grip
          handlers={handle.handlers}
          shown={hovered || handle.dragging || view.layout.compact}
          view={view}
          left={-2}
          label={`Reorder ${project.displayName}`}
        />
      </View>
      {collapsed || handle.dragging ? null : (
        <WorkspaceList group={reference.key} workspaces={workspaces} view={view} indent={WORKSPACE_INDENT} />
      )}
    </View>
  );
}

function HiddenProjectRow({ reference, view }: { reference: ProjectRef; view: ViewProps }) {
  const { setHidden, openRemove, projectNameLines, textScale } = usePrefs();
  const project = useProject(reference);
  const onRemove = useCallback(() => openRemove(reference), [openRemove, reference]);
  const onShow = useCallback(() => setHidden(reference.key, false), [setHidden, reference.key]);
  if (!project) return null;
  return (
    <View
      style={{
        minHeight: 28,
        paddingLeft: ROW_PADDING + GRIP_WIDTH,
        paddingRight: ROW_PADDING,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        marginHorizontal: 4,
      }}
    >
      <View style={{ opacity: 0.6 }}>
        <ProjectIcon project={project} theme={view.theme} textScale={textScale} />
      </View>
      <Text numberOfLines={projectNameLines} style={{ flex: 1, color: view.theme.colors.foregroundMuted, fontSize: scaled(textScale, 12) }}>
        {project.displayName}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Show ${project.displayName}`}
        onPress={onShow}
        hitSlop={6}
        style={{ paddingHorizontal: 2 }}
      >
        <Icon name="Eye" size={13} color={view.theme.colors.foregroundMuted} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remove ${project.displayName}`}
        onPress={onRemove}
        hitSlop={6}
        style={{ paddingHorizontal: 2 }}
      >
        <Icon name="Trash2" size={13} color={view.theme.colors.statusDanger} />
      </Pressable>
    </View>
  );
}

/** Collapsed-by-default list of hidden projects, each with a button to show it again. */
function HiddenProjects({ projects, view }: { projects: readonly ProjectRef[]; view: ViewProps }) {
  const { textScale } = usePrefs();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Divider view={view} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${open ? "Collapse" : "Expand"} hidden projects`}
        onPress={() => setOpen((value) => !value)}
        style={{
          minHeight: 28,
          paddingHorizontal: ROW_PADDING,
          marginHorizontal: 4,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
        }}
      >
        <Icon name={open ? "ChevronDown" : "ChevronRight"} size={CHEVRON_SIZE} color={view.theme.colors.foregroundMuted} />
        <Text style={{ color: view.theme.colors.foregroundMuted, fontSize: scaled(textScale, 11) }}>
          非表示のプロジェクト ({projects.length})
        </Text>
      </Pressable>
      {open ? projects.map((reference) => <HiddenProjectRow key={reference.key} reference={reference} view={view} />) : null}
    </View>
  );
}

export function DividedWorkspaces(view: ViewProps) {
  const settings = useSettings(layoutPreferences);
  const options = useSettings(sidebarOptions);
  const showHideButton = options.status === "ready" && options.values.showHideButton;
  const showPullRequests = options.status === "ready" && options.values.showPullRequests;
  const lines = (overflow: "truncate" | "wrap" | undefined): 1 | undefined => (overflow === "wrap" ? undefined : 1);
  const optionValues = options.status === "ready" ? options.values : null;
  const projectNameLines = lines(optionValues?.projectNameOverflow);
  const workspaceNameLines = lines(optionValues?.workspaceNameOverflow);
  const branchLines = lines(optionValues?.branchOverflow);
  const pullRequestTitleLines = lines(optionValues?.pullRequestTitleOverflow);
  const textScale = optionValues ? optionValues.fontSize / BASE_FONT_SIZE : 1;
  const childMode = optionValues?.childWorkspaces ?? "tree";
  // Which project each visible workspace is in; `where` sees one item, so parents are looked up here.
  const byProject = useWorkspaces({ where: visible, groupBy: (item) => item.project.key });
  const projectOf = useMemo(
    () => new Map(byProject.flatMap((group) => group.items.map((item) => [item.key, group.key] as const))),
    [byProject],
  );
  // A parent that is archived or in another project does not count, so its children stay reachable.
  const isChild = useCallback(
    (item: PluginWorkspaceSnapshot) =>
      childMode !== "flat" &&
      !item.pinnedAt &&
      !!item.parentWorkspace &&
      projectOf.get(item.parentWorkspace.key) === item.project.key,
    [childMode, projectOf],
  );
  const activity = useWaitingWorkspaces();
  const [dragging, setDragging] = useState(false);
  const [menuFor, setMenuFor] = useState<WorkspaceRef | null>(null);
  const closeMenu = useCallback(() => setMenuFor(null), []);
  const [projectMenuFor, setProjectMenuFor] = useState<ProjectRef | null>(null);
  const closeProjectMenu = useCallback(() => setProjectMenuFor(null), []);
  const [removeFor, setRemoveFor] = useState<ProjectRef | null>(null);
  const closeRemove = useCallback(() => setRemoveFor(null), []);

  const projects = useProjects({ orderBy: "displayName" });
  const pinned = useWorkspaces({
    where: (item) => !!item.pinnedAt && visible(item),
    orderBy: "pinnedAt",
  });
  // Show a change immediately while it saves; drop it once the revision moves or the save fails.
  const [optimistic, setOptimistic] = useState<{ revision: string; prefs: Prefs } | null>(null);
  const ready = settings.status === "ready";
  const prefs: Prefs = !ready
    ? EMPTY_PREFS
    : optimistic && optimistic.revision === settings.revision
      ? optimistic.prefs
      : { ...EMPTY_PREFS, ...settings.values };

  const save = useCallback(
    (change: (current: Prefs) => Partial<Prefs>) => {
      if (settings.status !== "ready") return;
      const current = settings.values;
      const next = { ...current, ...change(prefs) } as typeof current;
      setOptimistic({ revision: settings.revision, prefs: next });
      void settings.save(next, settings.revision).then((ok) => {
        if (!ok) setOptimistic(null);
      });
    },
    [settings, prefs],
  );

  const api = useMemo<PrefsApi>(
    () => ({
      prefs,
      showHideButton,
      showPullRequests,
      projectNameLines,
      workspaceNameLines,
      branchLines,
      pullRequestTitleLines,
      textScale,
      childMode,
      activity,
      isChild,
      setDragging,
      openMenu: setMenuFor,
      openProjectMenu: setProjectMenuFor,
      openRemove: setRemoveFor,
      toggleCollapsed: (key) =>
        save((c) => ({
          collapsed: c.collapsed.includes(key) ? c.collapsed.filter((k) => k !== key) : [...c.collapsed, key],
        })),
      setHidden: (key, hidden) =>
        save((c) => ({
          hidden: hidden ? (c.hidden.includes(key) ? c.hidden : [...c.hidden, key]) : c.hidden.filter((k) => k !== key),
        })),
      forgetProject: (key) =>
        save((c) => {
          const { [key]: _removed, ...workspaceOrder } = c.workspaceOrder;
          return {
            hidden: c.hidden.filter((k) => k !== key),
            collapsed: c.collapsed.filter((k) => k !== key),
            projectOrder: c.projectOrder.filter((k) => k !== key),
            workspaceOrder,
          };
        }),
      saveProjectOrder: (keys) => save((c) => ({ projectOrder: mergeOrder(keys, c.projectOrder) })),
      saveWorkspaceOrder: (group, keys) =>
        save((c) => ({
          workspaceOrder: { ...c.workspaceOrder, [group]: mergeOrder(keys, c.workspaceOrder[group] ?? []) },
        })),
    }),
    [prefs, showHideButton, showPullRequests, projectNameLines, workspaceNameLines, branchLines, pullRequestTitleLines, textScale, childMode, activity, isChild, save],
  );

  const orderedProjects = useMemo(
    () => applyOrder(projects, prefs.projectOrder, false).filter((p) => !prefs.hidden.includes(p.key)),
    [projects, prefs.projectOrder, prefs.hidden],
  );
  const hiddenProjects = useMemo(
    () => projects.filter((p) => prefs.hidden.includes(p.key)),
    [projects, prefs.hidden],
  );

  const heading = useMemo(
    () => ({
      color: view.theme.colors.foregroundMuted,
      fontSize: scaled(textScale, 11),
      paddingHorizontal: ROW_PADDING,
      paddingTop: 8,
      paddingBottom: 4,
    }),
    [view.theme, textScale],
  );

  return (
    <PrefsContext.Provider value={api}>
      <Text
        accessibilityRole="header"
        style={{
          color: view.theme.colors.foregroundMuted,
          fontSize: scaled(textScale, 11),
          fontWeight: "600",
          paddingHorizontal: ROW_PADDING + 4,
          paddingTop: 8,
          paddingBottom: 4,
        }}
      >
        ワークスペース
      </Text>
      <FollowUpSessions
        view={view}
        textScale={textScale}
        collapsed={prefs.collapsed.includes(FOLLOW_UP_GROUP)}
        onToggleCollapsed={() => api.toggleCollapsed(FOLLOW_UP_GROUP)}
      />
      <ScrollView style={{ flex: 1, minHeight: 0 }} scrollEnabled={!dragging} contentContainerStyle={{ paddingBottom: 12 }}>
        {pinned.length ? (
          <View>
            <Text accessibilityRole="header" style={heading}>
              Pinned
            </Text>
            <WorkspaceList group={PINNED_GROUP} workspaces={pinned} view={view} indent={GRIP_WIDTH} />
          </View>
        ) : null}
        <Reorderable
          items={orderedProjects}
          onReorder={api.saveProjectOrder}
          onDragChange={setDragging}
          renderItem={(reference, index, handle) => (
            <ProjectSection
              reference={reference}
              view={view}
              first={index === 0 && pinned.length === 0}
              handle={handle}
            />
          )}
        />
        {hiddenProjects.length ? <HiddenProjects projects={hiddenProjects} view={view} /> : null}
        {settings.saveError ? <Text style={heading}>{settings.saveError}</Text> : null}
      </ScrollView>
      <WorkspaceMenu reference={menuFor} theme={view.theme} onClose={closeMenu} />
      <ProjectMenu
        reference={projectMenuFor}
        theme={view.theme}
        onClose={closeProjectMenu}
        onSettings={(reference) => openProjectSettings(view, reference)}
        onRemove={api.openRemove}
      />
      <RemoveProjectDialog
        reference={removeFor}
        theme={view.theme}
        onClose={closeRemove}
        onRemoved={(reference) => api.forgetProject(reference.key)}
      />
    </PrefsContext.Provider>
  );
}
