import type { PluginChatFooterItemProps } from "@getpaseo/plugin/client";
import { useAgent } from "@getpaseo/plugin/client";
import { useMemo, useState } from "react";
import { Platform, Text, View, type TextStyle } from "react-native";
import { parseShellCommand, type Chip, type ParsedCommand, type Part, type PartKind, type Risk, type Segment, type Token } from "./shell";
import { usePendingShellPermissions } from "./usePendingPermissions";

type Theme = PluginChatFooterItemProps["theme"];

// generic の monospace だけだと、日本語環境の Chromium では太字が等幅でない書体になる。
// web は Paseo アプリのコードブロックと同じ並びを指定する。
const MONO: TextStyle = {
  fontFamily: Platform.select({
    ios: "Menlo",
    android: "monospace",
    default: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  }),
};
const LONG_COMMAND = 80;
/** ヒアドキュメントがこの行数を超えたら省略する。省略してよいのはここだけ（UI にも明記する）。 */
const HEREDOC_MAX_LINES = 12;
/** 省略するときに先頭から出す行数（加えて最後の行を出す） */
const HEREDOC_HEAD_LINES = 10;
const GUTTER_WIDTH = 16;
const GUTTER_GAP = 6;
/** 区切りのうち、意味が変わるので欄に出すもの。`;` と改行は行が分かれることで分かる。`&` は前の行の末尾に出す。 */
const SHOWN_SEPARATORS = new Set(["&&", "||", "|", "|&"]);
/** ヒアドキュメントをシェルスクリプトとして実行するコマンド。全行がコマンドなので本文を省略しない。 */
const RUNS_SHELL = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish", "ssh", "source", ".", "eval"]);
/** ヒアドキュメントをスクリプトとして実行するがシェルではないもの。中身は解析しない。 */
const RUNS_SCRIPT = new Set(["python", "python3", "node", "ruby", "perl", "deno", "bun", "osascript"]);
const SCRIPT_MAX_LINES = 40;
const SCRIPT_HEAD_LINES = 38;
/** 同じチップをまとめても残りがこれより多いときは、危険・注意以外を `+N` にする */
const MAX_CHIPS = 12;
type HeredocUse = "shell" | "script" | "data";
const VERDICT: Record<Risk, string> = {
  danger: "危険な操作あり",
  caution: "書き換え・実行あり",
  neutral: "不明なコマンドあり",
  readonly: "読み取りのみ",
};

/** 色はリスクだけに使う。danger / caution / readonly は意味色、不明は foreground。 */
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

/** `#rgb` `#rrggbb` `#rrggbbaa` `rgb()` `rgba()` を読む。読めなければ undefined。 */
function rgbOf(color: string): [number, number, number] | undefined {
  const value = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((h) => h + h).join("") : hex;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
  }
  const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(value);
  return fn ? [Number(fn[1]), Number(fn[2]), Number(fn[3])] : undefined;
}

function tint(color: string, alpha: number): string | undefined {
  const rgb = rgbOf(color);
  return rgb ? `rgba(${rgb.join(", ")}, ${alpha})` : undefined;
}

/** 文字列の色: foreground と foregroundMuted の中間（入れ子の Text の opacity はネイティブで効かないため）。 */
function softColor(theme: Theme): string {
  const a = rgbOf(theme.colors.foreground);
  const b = rgbOf(theme.colors.foregroundMuted);
  if (!a || !b) return theme.colors.foreground;
  return `rgb(${a.map((v, i) => Math.round((v + b[i]) / 2)).join(", ")})`;
}

function shouldShow(parsed: ParsedCommand, command: string): boolean {
  return (
    parsed.segments.length >= 2 ||
    command.length > LONG_COMMAND ||
    parsed.risk === "danger" ||
    parsed.risk === "caution"
  );
}

/** トークンや Part 1 つ分の表示。command は自分自身のリスクの色（入れ子の色は引き継がない）。 */
function Piece({ kind, text, risk, theme }: { kind: PartKind; text: string; risk?: Risk; theme: Theme }) {
  const c = theme.colors;
  switch (kind) {
    case "command":
      return <Text style={{ color: riskColor(theme, risk ?? "neutral"), fontWeight: "700" }}>{text}</Text>;
    case "redirect":
    case "env":
      // ファイルへ書くリダイレクトと、実行内容を変える環境変数（PATH など）だけ色を付ける
      return (
        <Text style={{ color: risk === "caution" || risk === "danger" ? riskColor(theme, risk) : c.foregroundMuted }}>
          {text}
        </Text>
      );
    case "keyword":
    case "funcdef":
    case "comment":
    case "separator":
    case "punct":
    case "heredoc":
      return <Text style={{ color: c.foregroundMuted }}>{text}</Text>;
    case "string":
      return <Text style={{ color: softColor(theme) }}>{text}</Text>;
    default:
      return <Text style={{ color: c.foreground }}>{text}</Text>;
  }
}

/** 不明なコマンド名の後ろの `?`。コマンドの文字ではないのでコピー対象から外す（ネイティブでは入ることがある）。 */
function UnknownMark({ theme }: { theme: Theme }) {
  return (
    <Text selectable={false} style={{ color: theme.colors.foregroundMuted }}>
      {" ?"}
    </Text>
  );
}

const isUnknown = (item: { kind: PartKind; risk?: Risk }) => item.kind === "command" && (item.risk ?? "neutral") === "neutral";

function TokenText({ token, theme, mark }: { token: Token; theme: Theme; mark: boolean }) {
  if (!token.parts) {
    return (
      <>
        <Piece kind={token.kind} text={token.text} risk={token.risk} theme={theme} />
        {mark && isUnknown(token) ? <UnknownMark theme={theme} /> : null}
      </>
    );
  }
  return (
    <>
      {token.parts.map((p, i) => (
        <Text key={i}>
          <Piece kind={p.kind} text={p.text} risk={p.risk} theme={theme} />
          {mark && isUnknown(p) ? <UnknownMark theme={theme} /> : null}
        </Text>
      ))}
    </>
  );
}

function Tokens({ tokens, theme, mark }: { tokens: Token[]; theme: Theme; mark: boolean }) {
  return (
    <>
      {tokens.map((t, i) => (
        <Text key={i}>
          {i > 0 ? " " : ""}
          {/* ラッパー（`time make`）は最後のコマンド語にだけ付ける */}
          <TokenText token={t} theme={theme} mark={mark && tokens[i + 1]?.kind !== "command"} />
        </Text>
      ))}
    </>
  );
}

/** parts を行ごとに分ける。末尾の空行は捨てる。 */
function splitLines(parts: Part[]): Part[][] {
  const lines: Part[][] = [[]];
  for (const p of parts) {
    p.text.split("\n").forEach((text, i) => {
      if (i > 0) lines.push([]);
      if (text) lines[lines.length - 1].push({ ...p, text });
    });
  }
  while (lines.length > 1 && lines[lines.length - 1].length === 0) lines.pop();
  return lines;
}

function HeredocLines({ lines, theme, style }: { lines: Part[][]; theme: Theme; style: TextStyle[] }) {
  return (
    <Text selectable style={style}>
      {lines.map((line, i) => (
        <Text key={i}>
          {i > 0 ? "\n" : ""}
          {line.map((p, j) => (
            <Piece key={j} kind={p.kind} text={p.text} risk={p.risk} theme={theme} />
          ))}
        </Text>
      ))}
    </Text>
  );
}

/**
 * 省略しても出す行。コマンドがある行、`$( )` / バッククォートが続いている行、理由の付いた行。
 * 実行される内容を隠さないため。
 */
function mustShow(lines: Part[][]): boolean[] {
  let open = 0;
  let backtick = false;
  return lines.map((line) => {
    let show = open > 0 || backtick;
    for (const p of line) {
      if (p.kind === "command" || p.reason) show = true;
      if (p.kind !== "punct") continue;
      show = true;
      if (p.text === "`") backtick = !backtick;
      else if (p.text.endsWith("(")) open++;
      else if (p.text === ")") open = Math.max(0, open - 1);
    }
    return show;
  });
}

/** 出す行のかたまりと、省略する行数を順に並べる。1 行だけの省略はしない。 */
function elide(lines: Part[][], max: number, head: number): (Part[][] | number)[] {
  if (lines.length <= max) return [lines];
  const keep = mustShow(lines).map((must, i) => must || i < head || i === lines.length - 1);
  keep.forEach((shown, i) => {
    if (!shown && keep[i - 1] && keep[i + 1]) keep[i] = true;
  });
  const runs: (Part[][] | number)[] = [];
  lines.forEach((line, i) => {
    const last = runs[runs.length - 1];
    if (keep[i]) {
      if (Array.isArray(last)) last.push(line);
      else runs.push([line]);
    } else if (typeof last === "number") runs[runs.length - 1] = last + 1;
    else runs.push(1);
  });
  return runs;
}

function Heredoc({ token, theme, text, use }: { token: Token; theme: Theme; text: TextStyle[]; use: HeredocUse }) {
  const lines = splitLines(token.parts ?? [{ kind: "heredoc", text: token.text }]);
  const runs =
    use === "shell"
      ? [lines]
      : use === "script"
        ? elide(lines, SCRIPT_MAX_LINES, SCRIPT_HEAD_LINES)
        : elide(lines, HEREDOC_MAX_LINES, HEREDOC_HEAD_LINES);
  return (
    <View
      style={{ borderLeftWidth: 1, borderLeftColor: theme.colors.foregroundMuted, paddingLeft: 8, marginLeft: 2, marginTop: 2 }}
    >
      {runs.map((run, i) =>
        typeof run === "number" ? (
          <Text key={i} selectable={false} style={{ color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 }}>
            … {run} 行省略{use === "script" ? "（このスクリプトは中身を解析していません）" : ""}
          </Text>
        ) : (
          <HeredocLines key={i} lines={run} theme={theme} style={text} />
        ),
      )}
    </View>
  );
}

/** この行のヒアドキュメントが何に渡るか（同じ行か、パイプの後段で判断する）。 */
function heredocUse(segments: Segment[], index: number): HeredocUse {
  let use: HeredocUse = "data";
  for (let i = index; i < segments.length && (i === index || segments[i].pipeStage > 0); i++) {
    for (const word of segments[i].commandName?.split(" ") ?? []) {
      const name = word.slice(word.lastIndexOf("/") + 1);
      if (RUNS_SHELL.has(name)) return "shell";
      if (RUNS_SCRIPT.has(name)) use = "script";
    }
  }
  return use;
}

/** 行にある理由ラベル（重複は 1 つにまとめる）。 */
function reasonsOf(segment: Segment): [string, Risk][] {
  const found = new Map<string, Risk>();
  for (const token of segment.tokens) {
    for (const item of [token, ...(token.parts ?? [])]) {
      if (item.reason && !found.has(item.reason)) found.set(item.reason, item.risk ?? segment.risk);
    }
  }
  return [...found];
}

/**
 * 行のラベル（理由と「バックグラウンド」）。コマンドの文字ではないので選択できない。
 * below: 行の下に置くとき。どの行のものかが分かるように `└` を付ける。
 */
function Labels({
  reasons,
  background,
  theme,
  below,
}: {
  reasons: [string, Risk][];
  background: boolean;
  theme: Theme;
  below: boolean;
}) {
  const size = theme.fontSize?.sm ?? 12;
  return (
    <Text
      selectable={false}
      style={{ fontSize: size, lineHeight: Math.round(size * (below ? 1.3 : 1.5)), color: theme.colors.foregroundMuted }}
    >
      {below ? "└ " : ""}
      {reasons.map(([reason, risk], i) => (
        <Text key={reason}>
          {i > 0 ? " · " : ""}
          <Text style={{ color: riskColor(theme, risk) }}>{reason}</Text>
        </Text>
      ))}
      {background ? `${reasons.length > 0 ? " · " : ""}バックグラウンド` : ""}
    </Text>
  );
}

function SegmentRow({
  segment,
  theme,
  size,
  compact,
  width,
  separator,
  background,
  heredocUse: use,
  mark,
}: {
  segment: Segment;
  /** 行の前の欄に出す区切り */
  separator: string;
  /** この行の後ろに `&` がある */
  background: boolean;
  /** ヒアドキュメントが何に渡るか */
  heredocUse: HeredocUse;
  /** 不明なコマンド名に `?` を付ける */
  mark: boolean;
  theme: Theme;
  size: number;
  compact: boolean;
  /** 行全体の幅 */
  width: number;
}) {
  const c = theme.colors;
  const lineHeight = Math.round(size * 1.5);
  const text: TextStyle[] = [MONO, { fontSize: size, lineHeight, color: c.foreground }];
  const inline = segment.tokens.filter((t) => t.kind !== "heredoc");
  const heredocs = segment.tokens.filter((t) => t.kind === "heredoc");
  const reasons = reasonsOf(segment);
  const indent = (segment.pipeStage > 0 ? 12 : 0) + segment.depth * 14;

  // コマンド語までを左の列に置き、折り返した引数が引数の位置にそろうようにする。
  // コマンド語までが長いとき（長いパスなど）は 1 つのかたまりで折り返す。
  const split = segment.commandTokens.length > 0 ? Math.max(...segment.commandTokens) + 1 : 0;
  const prefix = inline.slice(0, split);
  const rest = inline.slice(split);
  const prefixText = prefix.map((t) => t.text).join(" ");
  const charWidth = size * 0.6;
  const hanging =
    rest.length > 0 &&
    prefix.length > 0 &&
    !prefixText.includes("\n") &&
    prefixText.length * charWidth <= (width - GUTTER_WIDTH - GUTTER_GAP - indent) * 0.45;

  const labelled = reasons.length > 0 || background;
  const ampersand = background ? <Text style={{ color: c.foregroundMuted }}> &</Text> : null;

  return (
    <View style={{ flexDirection: "row", gap: GUTTER_GAP }}>
      <Text style={[...text, { width: GUTTER_WIDTH, textAlign: "right", color: c.foregroundMuted }]}>{separator}</Text>
      <View style={{ flex: 1, minWidth: 0, paddingLeft: indent }}>
        {/* 本文は縮むだけで伸びない。ラベルはすぐ後ろに続き、本文が幅いっぱいなら次の行へ回る。 */}
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", columnGap: 12 }}>
          <View style={{ flexShrink: 1, maxWidth: "100%", minWidth: 0, flexDirection: "row", alignItems: "flex-start", gap: charWidth }}>
            {hanging ? (
              <>
                <Text selectable style={[...text, { flexShrink: 0 }]}>
                  <Tokens tokens={prefix} theme={theme} mark={mark} />
                </Text>
                <Text selectable style={[...text, { flexShrink: 1, minWidth: 0 }]}>
                  <Tokens tokens={rest} theme={theme} mark={mark} />
                  {ampersand}
                </Text>
              </>
            ) : (
              <Text selectable style={[...text, { flexShrink: 1, minWidth: 0 }]}>
                <Tokens tokens={inline} theme={theme} mark={mark} />
                {ampersand}
              </Text>
            )}
          </View>
          {!compact && labelled ? <Labels reasons={reasons} background={background} theme={theme} below={false} /> : null}
        </View>
        {compact && labelled ? <Labels reasons={reasons} background={background} theme={theme} below /> : null}
        {heredocs.map((t, i) => (
          <Heredoc key={i} token={t} theme={theme} text={text} use={use} />
        ))}
      </View>
    </View>
  );
}

type GroupedChip = Chip & { count: number };

/**
 * 同じ名前・リスク・入れ子・理由のチップを最初の位置にまとめる。
 * 残りが多いときは先頭 MAX_CHIPS 個と、危険・注意のすべてを出す（危険・注意は落とさない）。
 */
function groupChips(chips: Chip[]): { shown: GroupedChip[]; hidden: number } {
  const groups = new Map<string, GroupedChip>();
  for (const chip of chips) {
    const key = JSON.stringify([chip.name, chip.risk, chip.nested, chip.reason ?? ""]);
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { ...chip, count: 1 });
  }
  const shown: GroupedChip[] = [];
  let hidden = 0;
  [...groups.values()].forEach((group, i) => {
    if (i < MAX_CHIPS || group.risk === "danger" || group.risk === "caution") shown.push(group);
    else hidden += group.count;
  });
  return { shown, hidden };
}

/** 要約チップ。危険は塗り＋`!`、不明は `?` を付け、色だけに頼らない。不明は危険より目立たせない。 */
function ChipView({ chip, theme, size }: { chip: GroupedChip; theme: Theme; size: number }) {
  const { name, risk, nested, count } = chip;
  const c = theme.colors;
  const color = riskColor(theme, risk);
  const borderColor =
    risk === "neutral" ? c.foregroundMuted : risk === "readonly" ? (tint(color, 0.45) ?? color) : color;
  // 塗りはチップの文字が 4.5:1 を保てる濃さにする（ダークの danger は 0.18 だと 4.35）
  const backgroundColor = risk === "danger" ? tint(color, 0.15) : risk === "caution" ? tint(color, 0.1) : undefined;
  return (
    <View
      style={{
        borderWidth: 1,
        borderStyle: nested ? "dashed" : "solid",
        borderColor,
        backgroundColor,
        borderRadius: 5,
        paddingHorizontal: 5,
      }}
    >
      <Text
        style={[MONO, { color, fontSize: size, lineHeight: Math.round(size * 1.5), fontWeight: risk === "danger" || risk === "caution" ? "700" : "400" }]}
      >
        {risk === "danger" ? "! " : ""}
        {name}
        {risk === "neutral" ? " ?" : ""}
        {count > 1 ? (
          // 塗りのあるチップでは灰色が 4.5:1 を割るので、チップの色のままにする
          <Text style={{ color: backgroundColor ? color : c.foregroundMuted, fontWeight: "400" }}> ×{count}</Text>
        ) : null}
      </Text>
    </View>
  );
}

function CommandCard({
  cwd,
  parsed,
  theme,
  compact,
}: {
  /** エージェントの作業ディレクトリと違うときだけ渡す */
  cwd?: string;
  parsed: ParsedCommand;
  theme: Theme;
  compact: boolean;
}) {
  const c = theme.colors;
  const small = theme.fontSize?.sm ?? 12;
  const base = theme.fontSize?.base ?? 14;
  const code = theme.fontSize?.code ?? 12;
  const [width, setWidth] = useState(compact ? 340 : 780);
  const verdictColor = riskColor(theme, parsed.risk);
  // `&&` などで終わる不完全なコマンドだけ、末尾の区切りを 1 行にする（`&` は最後の行の末尾に出す）
  const chips = groupChips(parsed.commands);
  const trailing = SHOWN_SEPARATORS.has(parsed.trailingSeparator) ? parsed.trailingSeparator : "";
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: c.border,
        borderLeftWidth: 3,
        borderLeftColor: parsed.risk === "neutral" ? c.foregroundMuted : verdictColor,
        borderRadius: 6,
        backgroundColor: c.surface1,
        paddingVertical: compact ? 6 : 8,
        paddingHorizontal: compact ? 8 : 10,
        marginBottom: 12,
        gap: 6,
      }}
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 6, rowGap: 4 }}>
        <Text style={{ fontSize: small, color: c.foregroundMuted, marginRight: 4 }}>
          推定:{" "}
          <Text style={{ color: verdictColor, fontSize: base, fontWeight: "700" }}>{VERDICT[parsed.risk]}</Text>
          {parsed.commands.length > 0 ? ` · ${parsed.commands.length} コマンド` : ""}
        </Text>
        {chips.shown.map((chip, i) => (
          <ChipView key={i} chip={chip} theme={theme} size={code} />
        ))}
        {chips.hidden > 0 ? (
          <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 5, paddingHorizontal: 5 }}>
            <Text style={[MONO, { color: c.foregroundMuted, fontSize: code, lineHeight: Math.round(code * 1.5) }]}>
              +{chips.hidden}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={{ gap: 2 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {parsed.segments.map((s, i) => {
          const next = i + 1 < parsed.segments.length ? parsed.segments[i + 1].separator : parsed.trailingSeparator;
          return (
            <SegmentRow
              key={i}
              segment={s}
              // 前の行が無い `&` は行の末尾に出せないので、欄に残す
              separator={SHOWN_SEPARATORS.has(s.separator) || (i === 0 && s.separator === "&") ? s.separator : ""}
              background={next === "&"}
              heredocUse={heredocUse(parsed.segments, i)}
              mark={parsed.risk === "neutral"}
              theme={theme}
              size={code}
              compact={compact}
              width={width}
            />
          );
        })}
        {trailing ? (
          <View style={{ flexDirection: "row", gap: GUTTER_GAP }}>
            <Text style={[MONO, { width: GUTTER_WIDTH, textAlign: "right", color: c.foregroundMuted, fontSize: code }]}>
              {trailing}
            </Text>
          </View>
        ) : null}
      </View>
      {cwd ? (
        <Text selectable style={[MONO, { color: c.foregroundMuted, fontSize: small }]}>
          cwd: {cwd}
        </Text>
      ) : null}
    </View>
  );
}

const trimSlash = (path: string) => path.replace(/(.)\/+$/, "$1");

export function PermissionPreview({ theme, layout, agentId }: PluginChatFooterItemProps) {
  const pending = usePendingShellPermissions(agentId);
  const agentCwd = useAgent(agentId, (a) => a.cwd);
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
          cwd={p.cwd && (!agentCwd || trimSlash(p.cwd) !== trimSlash(agentCwd)) ? p.cwd : undefined}
          parsed={p.parsed}
          theme={theme}
          compact={layout.compact}
        />
      ))}
    </View>
  );
}
