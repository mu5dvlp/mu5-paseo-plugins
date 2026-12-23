import type { PluginChatFooterItemProps } from "@getpaseo/plugin/client";
import { useMemo } from "react";
import { Platform, Text, View, type TextStyle } from "react-native";
import { parseShellCommand, type ParsedCommand, type Risk, type Segment, type Token } from "./shell";
import { usePendingShellPermissions } from "./usePendingPermissions";

type Theme = PluginChatFooterItemProps["theme"];

const MONO: TextStyle = { fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }) };
/** ヒアドキュメント本体の表示行数の上限。ここだけ省略してよい（UI にも明記する）。 */
const HEREDOC_MAX_LINES = 12;
const LONG_COMMAND = 80;

/**
 * リスクの色は theme.colors の意味色をそのまま使う（ライト / ダークの両方で読める）。
 * danger = statusDanger, caution = statusWarning, readonly = statusSuccess, neutral(不明) = foreground。
 * 色だけに頼らないよう、フッターの注記と各行のコマンド名の太字で補う。
 */
function riskColor(theme: Theme, risk: Risk): string {
  const c = theme.colors;
  switch (risk) {
    case "danger":
      return c.statusDanger;
    case "caution":
      return c.statusWarning;
    case "readonly":
      return c.statusSuccess;
    default:
      return c.foreground;
  }
}

function shouldShow(parsed: ParsedCommand, command: string): boolean {
  return (
    parsed.segments.length >= 2 ||
    command.length > LONG_COMMAND ||
    parsed.risk === "danger" ||
    parsed.risk === "caution"
  );
}

function separatorLabel(sep: string): string {
  return sep === "\n" ? "⏎" : sep;
}

function TokenText({ token, theme, risk }: { token: Token; theme: Theme; risk: Risk }) {
  const c = theme.colors;
  switch (token.kind) {
    case "command":
      return <Text style={{ color: riskColor(theme, risk), fontWeight: "700" }}>{token.text}</Text>;
    case "env":
    case "keyword":
    case "comment":
      return <Text style={{ color: c.foregroundMuted }}>{token.text}</Text>;
    case "string":
      return <Text style={{ color: c.accent }}>{token.text}</Text>;
    case "redirect":
      return <Text style={{ color: c.foreground, fontStyle: "italic", textDecorationLine: "underline" }}>{token.text}</Text>;
    default:
      return <Text style={{ color: c.foreground }}>{token.text}</Text>;
  }
}

function Heredoc({ text, theme, size }: { text: string; theme: Theme; size: number }) {
  const lines = text.split("\n");
  const shown = lines.slice(0, HEREDOC_MAX_LINES);
  const hidden = lines.length - shown.length;
  return (
    <View style={{ marginTop: 2 }}>
      <Text selectable style={[MONO, { color: theme.colors.foregroundMuted, fontSize: size }]}>
        {shown.join("\n")}
      </Text>
      {hidden > 0 ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: size, fontStyle: "italic" }}>
          … あと {hidden} 行（ヒアドキュメントは先頭 {HEREDOC_MAX_LINES} 行だけ表示）
        </Text>
      ) : null}
    </View>
  );
}

function SegmentRow({ segment, theme, size }: { segment: Segment; theme: Theme; size: number }) {
  const c = theme.colors;
  const inline = segment.tokens.filter((t) => t.kind !== "heredoc");
  const heredocs = segment.tokens.filter((t) => t.kind === "heredoc");
  return (
    <View style={{ flexDirection: "row", gap: 6 }}>
      <Text style={[MONO, { width: 26, textAlign: "right", color: c.foregroundMuted, fontSize: size }]}>
        {separatorLabel(segment.separator)}
      </Text>
      <View style={{ flex: 1, minWidth: 0, paddingLeft: segment.pipeStage > 0 ? 12 : 0 }}>
        <Text selectable style={[MONO, { fontSize: size, color: c.foreground }]}>
          {inline.map((t, i) => (
            <Text key={i}>
              {i > 0 ? " " : ""}
              <TokenText token={t} theme={theme} risk={segment.risk} />
            </Text>
          ))}
        </Text>
        {heredocs.map((t, i) => (
          <Heredoc key={i} text={t.text} theme={theme} size={size} />
        ))}
        {segment.nested.length > 0 ? (
          <Text style={{ fontSize: size, color: c.foregroundMuted, marginTop: 2 }}>
            内部で実行:{" "}
            {segment.nested.map((n, i) => (
              <Text key={i} style={{ color: riskColor(theme, n.risk), fontWeight: "700" }}>
                {i > 0 ? ", " : ""}
                {n.name}
              </Text>
            ))}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function CommandCard({
  cwd,
  parsed,
  theme,
  compact,
}: {
  cwd?: string;
  parsed: ParsedCommand;
  theme: Theme;
  compact: boolean;
}) {
  const c = theme.colors;
  const small = theme.fontSize?.sm ?? 12;
  const code = theme.fontSize?.code ?? 12;
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: 8,
        backgroundColor: c.surface1,
        padding: compact ? 8 : 12,
        marginBottom: 8,
        gap: compact ? 6 : 8,
      }}
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <Text style={{ color: c.foregroundMuted, fontSize: small, fontWeight: "600" }}>
          コマンドの内訳 · {parsed.segments.length}
        </Text>
        {parsed.commands.map((cmd, i) => (
          <View
            key={i}
            style={{
              borderWidth: 1,
              borderColor: riskColor(theme, cmd.risk),
              borderRadius: 6,
              paddingHorizontal: 6,
              paddingVertical: 1,
            }}
          >
            <Text style={[MONO, { color: riskColor(theme, cmd.risk), fontSize: code, fontWeight: "700" }]}>
              {cmd.name}
            </Text>
          </View>
        ))}
      </View>
      <View style={{ gap: 4 }}>
        {parsed.segments.map((s, i) => (
          <SegmentRow key={i} segment={s} theme={theme} size={code} />
        ))}
        {parsed.trailingSeparator ? (
          <View style={{ flexDirection: "row", gap: 6 }}>
            <Text style={[MONO, { width: 26, textAlign: "right", color: c.foregroundMuted, fontSize: code }]}>
              {separatorLabel(parsed.trailingSeparator)}
            </Text>
            <Text style={{ color: c.foregroundMuted, fontSize: small }}>（バックグラウンド実行など）</Text>
          </View>
        ) : null}
      </View>
      {cwd ? (
        <Text selectable style={[MONO, { color: c.foregroundMuted, fontSize: small }]}>
          cwd: {cwd}
        </Text>
      ) : null}
      <Text style={{ color: c.foregroundMuted, fontSize: small }}>
        色は目安です（赤: 危険 / 黄: 注意 / 緑: 読み取り中心 / 無色: 不明）。元のコマンドは下の確認カードで確かめてください。
      </Text>
    </View>
  );
}

export function PermissionPreview({ theme, layout, agentId }: PluginChatFooterItemProps) {
  const pending = usePendingShellPermissions(agentId);
  const parsedList = useMemo(
    () => pending.map((p) => ({ ...p, parsed: parseShellCommand(p.command) })),
    [pending],
  );
  const visible = parsedList.filter((p) => shouldShow(p.parsed, p.command));
  if (visible.length === 0) return null;
  return (
    <View>
      {visible.map((p) => (
        <CommandCard
          key={p.id}
          cwd={p.cwd}
          parsed={p.parsed}
          theme={theme}
          compact={layout.compact}
        />
      ))}
    </View>
  );
}
