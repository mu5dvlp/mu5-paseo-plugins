import { Icon } from "@getpaseo/plugin/client/ui";
import { memo } from "react";
import { Pressable, Text, View } from "react-native";
import { STATE_LABEL, isActive, type ComposeProject, type Container, type DockerAction } from "../shared/docker";
import { SmallButton, StateDot, TABULAR, formatPorts, stateColor, type Theme } from "./common";

interface GroupRowProps {
  theme: Theme;
  compact: boolean;
  groupKey: string;
  title: string;
  project?: ComposeProject;
  running: number;
  total: number;
  workingDir?: string;
  open: boolean;
  highlight: boolean;
  busy: DockerAction | undefined;
  onToggle(key: string): void;
  onProjectAction(project: ComposeProject, action: DockerAction): void;
}

export const GroupRow = memo(function GroupRow(props: GroupRowProps) {
  const { theme, compact, project } = props;
  const c = theme.colors;
  const busy = props.busy;
  const buttons = project ? (
    <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
      <SmallButton
        theme={theme}
        label="起動"
        accessibilityLabel={`${props.title} をすべて起動`}
        busy={busy === "start"}
        disabled={!!busy || props.running >= props.total}
        onPress={() => props.onProjectAction(project, "start")}
      />
      <SmallButton
        theme={theme}
        label="停止"
        accessibilityLabel={`${props.title} をすべて停止`}
        busy={busy === "stop"}
        disabled={!!busy || props.running === 0}
        onPress={() => props.onProjectAction(project, "stop")}
      />
      <SmallButton
        theme={theme}
        label="再起動"
        accessibilityLabel={`${props.title} をすべて再起動`}
        busy={busy === "restart"}
        disabled={!!busy || props.total === 0}
        onPress={() => props.onProjectAction(project, "restart")}
      />
    </View>
  ) : null;

  return (
    <View
      style={{
        marginTop: 14,
        gap: 6,
        padding: compact ? 10 : 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: props.highlight ? c.accent : c.border,
        backgroundColor: c.surface1,
        flexDirection: compact ? "column" : "row",
        alignItems: compact ? "stretch" : "center",
      }}
    >
      <Pressable
        onPress={() => props.onToggle(props.groupKey)}
        accessibilityRole="button"
        accessibilityLabel={`${props.title} を${props.open ? "閉じる" : "開く"}`}
        accessibilityState={{ expanded: props.open }}
        style={{ flex: compact ? undefined : 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 }}
      >
        <Icon name={props.open ? "ChevronDown" : "ChevronRight"} size={16} color={c.foregroundMuted} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Text numberOfLines={1} style={{ color: c.foreground, fontSize: 14, fontWeight: "600", flexShrink: 1 }}>
              {props.title}
            </Text>
            <Text style={[{ color: props.running > 0 ? c.statusSuccess : c.foregroundMuted, fontSize: 12 }, TABULAR]}>
              {props.running}/{props.total} 実行中
            </Text>
            {props.highlight ? (
              <View style={{ borderWidth: 1, borderColor: c.accent, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 }}>
                <Text style={{ color: c.accent, fontSize: 11 }}>このワークスペース</Text>
              </View>
            ) : null}
          </View>
          {props.workingDir ? (
            <Text numberOfLines={1} ellipsizeMode="head" style={{ color: c.foregroundMuted, fontSize: 11 }}>
              {props.workingDir}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {buttons}
    </View>
  );
});

interface ContainerRowProps {
  theme: Theme;
  compact: boolean;
  container: Container;
  projectName?: string;
  /** 実行中の操作。無ければ実行中ではない。 */
  busyAction: DockerAction | undefined;
  /** 同じプロジェクトの操作中で、個別には触れない。 */
  locked: boolean;
  onAction(container: Container, action: DockerAction): void;
  onLogs(container: Container): void;
}

export const ContainerRow = memo(function ContainerRow({
  theme,
  compact,
  container,
  projectName,
  busyAction,
  locked,
  onAction,
  onLogs,
}: ContainerRowProps) {
  const c = theme.colors;
  const disabled = !!busyAction || locked;
  const active = isActive(container.state);
  const title = container.service ?? container.name;
  const number = container.containerNumber && container.containerNumber > 1 ? ` #${container.containerNumber}` : "";
  const ports = formatPorts(container.ports);
  const buttons = (
    <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
      <SmallButton
        theme={theme}
        label="起動"
        accessibilityLabel={`${container.name} を起動`}
        busy={busyAction === "start"}
        disabled={disabled || active}
        onPress={() => onAction(container, "start")}
      />
      <SmallButton
        theme={theme}
        label="停止"
        accessibilityLabel={`${container.name} を停止`}
        busy={busyAction === "stop"}
        disabled={disabled || !active}
        onPress={() => onAction(container, "stop")}
      />
      <SmallButton
        theme={theme}
        label="再起動"
        accessibilityLabel={`${container.name} を再起動`}
        busy={busyAction === "restart"}
        disabled={disabled || !active}
        onPress={() => onAction(container, "restart")}
      />
      <SmallButton theme={theme} label="ログ" accessibilityLabel={`${container.name} のログを開く`} onPress={() => onLogs(container)} />
    </View>
  );
  return (
    <View
      accessible={false}
      style={{
        marginLeft: projectName ? (compact ? 8 : 16) : 0,
        paddingVertical: 8,
        paddingHorizontal: 10,
        gap: 6,
        borderBottomWidth: 1,
        borderBottomColor: c.border,
        flexDirection: compact ? "column" : "row",
        alignItems: compact ? "stretch" : "center",
      }}
    >
      <View style={{ flex: compact ? undefined : 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <StateDot theme={theme} state={container.state} />
          <Text numberOfLines={1} style={{ flexShrink: 1, color: c.foreground, fontSize: 13, fontWeight: "600" }}>
            {title}
            {number}
          </Text>
          <Text style={{ color: stateColor(theme, container.state), fontSize: 12 }}>{STATE_LABEL[container.state]}</Text>
        </View>
        <Text numberOfLines={1} style={{ color: c.foregroundMuted, fontSize: 12 }}>
          {container.image} · {container.status}
        </Text>
        {ports ? (
          <Text numberOfLines={2} selectable style={[{ color: c.foregroundMuted, fontSize: 11 }, TABULAR]}>
            {ports}
          </Text>
        ) : null}
      </View>
      {buttons}
    </View>
  );
});
