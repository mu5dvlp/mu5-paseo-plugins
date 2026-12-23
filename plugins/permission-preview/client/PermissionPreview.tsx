import type { PluginChatFooterItemProps } from "@getpaseo/plugin/client";
import { useMemo } from "react";
import { Platform, Text, View, type TextStyle } from "react-native";
import { parseShellCommand, type ParsedCommand, type Part, type PartKind, type Risk, type Segment, type Token } from "./shell";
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

/** トークンや Part 1 つ分の表示。command は自分自身のリスクの色（入れ子の色は引き継がない）。 */
function Piece({ kind, text, risk, theme }: { kind: PartKind; text: string; risk?: Risk; theme: Theme }) {
  const c = theme.colors;
  switch (kind) {
    case "command":
      return <Text style={{ color: riskColor(theme, risk ?? "neutral"), fontWeight: "700" }}>{text}</Text>;
    case "env":
    case "keyword":
    case "comment":
    case "separator":
    case "punct":
    case "heredoc":
      return <Text style={{ color: c.foregroundMuted }}>{text}</Text>;
    case "funcdef":
      return <Text style={{ color: c.foregroundMuted, fontStyle: "italic" }}>{text}</Text>;
    case "string":
      return <Text style={{ color: c.accent }}>{text}</Text>;
    case "redirect":
      return <Text style={{ color: c.foreground, fontStyle: "italic", textDecorationLine: "underline" }}>{text}</Text>;
    default:
      return <Text style={{ color: c.foreground }}>{text}</Text>;
  }
}

function TokenText({ token, theme }: { token: Token; theme: Theme }) {
  if (!token.parts) return <Piece kind={token.kind} text={token.text} risk={token.risk} theme={theme} />;
  return (
    <>
      {token.parts.map((p, i) => (
        <Piece key={i} kind={p.kind} text={p.text} risk={p.risk} theme={theme} />
      ))}
    </>
  );
}

/** parts を先頭 maxLines 行までに切る。切った行数も返す。 */
function capParts(parts: Part[], maxLines: number): { parts: Part[]; hidden: number } {
  const out: Part[] = [];
  let lines = 1;
  let total = 1;
  for (const p of parts) total += p.text.split("\n").length - 1;
  for (const p of parts) {
    const pieces = p.text.split("\n");
    let keep = "";
    let stopped = false;
    for (let k = 0; k < pieces.length; k++) {
      if (k > 0) {
        if (lines >= maxLines) {
          stopped = true;
          break;
        }
        lines++;
        keep += "\n";
      }
      keep += pieces[k];
    }
    out.push({ ...p, text: keep });
    if (stopped) break;
  }
  return { parts: out, hidden: Math.max(0, total - maxLines) };
}

function Heredoc({ token, theme, size }: { token: Token; theme: Theme; size: number }) {
  let shownParts: Part[];
  let hidden: number;
  if (token.parts) {
    ({ parts: shownParts, hidden } = capParts(token.parts, HEREDOC_MAX_LINES));
  } else {
    const lines = token.text.split("\n");
    shownParts = [{ kind: "heredoc", text: lines.slice(0, HEREDOC_MAX_LINES).join("\n") }];
    hidden = Math.max(0, lines.length - HEREDOC_MAX_LINES);
  }
  return (
    <View style={{ marginTop: 2 }}>
      <Text selectable style={[MONO, { fontSize: size }]}>
        {shownParts.map((p, i) => (
          <Piece key={i} kind={p.kind} text={p.text} risk={p.risk} theme={theme} />
        ))}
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
      <View style={{ flex: 1, minWidth: 0, paddingLeft: (segment.pipeStage > 0 ? 12 : 0) + segment.depth * 14 }}>
        <Text selectable style={[MONO, { fontSize: size, color: c.foreground }]}>
          {inline.map((t, i) => (
            <Text key={i}>
              {i > 0 ? " " : ""}
              <TokenText token={t} theme={theme} />
            </Text>
          ))}
        </Text>
        {heredocs.map((t, i) => (
          <Heredoc key={i} token={t} theme={theme} size={size} />
        ))}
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
          コマンドの内訳 · {parsed.commands.length}
        </Text>
        {parsed.commands.map((cmd, i) => (
          <View
            key={i}
            style={{
              borderWidth: 1,
              borderStyle: cmd.nested ? "dashed" : "solid",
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
        色は目安です（赤: 危険 / 黄: 注意 / 緑: 読み取り中心 / 無色: 不明）。破線のチップは $( ) や -c の中のコマンドです。元のコマンドは下の確認カードで確かめてください。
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
