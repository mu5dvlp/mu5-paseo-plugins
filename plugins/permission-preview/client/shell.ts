// シェルコマンドを「1 コマンド 1 行」に分解し、リスクを推定する純粋なパーサ。
// import は一切無い（Node 単体でテストできる）。例外は投げない。
//
// 方針: トークンは必ず元の文字列のスライスにする。区切り文字と全トークンのテキストを
// 連結すると、元の文字列の空白以外の文字が 1 つも欠けない（カードは何も隠さない）。

export type Risk = "danger" | "caution" | "neutral" | "readonly";
export type TokenKind = "command" | "keyword" | "env" | "string" | "redirect" | "comment" | "heredoc" | "arg";

export interface Token {
  kind: TokenKind;
  text: string;
}

export interface NestedCommand {
  name: string;
  risk: Risk;
}

export interface Segment {
  /** この行の直前の区切り（`&&` `||` `;` `|` `|&` `&` `\n`）。先頭は空文字。 */
  separator: string;
  /** パイプラインの何段目か。0 = 先頭（または単独）。 */
  pipeStage: number;
  tokens: Token[];
  /** コマンド名（ラッパーがあれば `sudo rm` のように連結）。無ければ null。 */
  commandName: string | null;
  /** `$( )` / バッククォート / `( )` / `{ }` の中にあるコマンド */
  nested: NestedCommand[];
  /** このセグメント自身のリスク（入れ子を含まない） */
  ownRisk: Risk;
  /** 入れ子を含めた最終リスク */
  risk: Risk;
}

export interface ParsedCommand {
  segments: Segment[];
  /** 最後のコマンドの後ろに残った区切り（例: 末尾の `&`）。 */
  trailingSeparator: string;
  risk: Risk;
  /** 実行順のコマンド名とリスク（要約チップ用） */
  commands: { name: string; risk: Risk }[];
}

// ---------------------------------------------------------------------------
// リスク表（ここを編集する）。名前はコマンドのベース名（/bin/rm → rm）で照合する。
// ---------------------------------------------------------------------------

/** 常に danger */
export const DANGER_COMMANDS: readonly string[] = [
  "rm", "rmdir", "sudo", "doas", "dd", "shred", "truncate",
  "kill", "killall", "pkill", "chmod", "chown",
];
/** この接頭辞で始まるものは danger（mkfs.ext4 など） */
export const DANGER_PREFIXES: readonly string[] = ["mkfs"];
/** 常に caution */
export const CAUTION_COMMANDS: readonly string[] = [
  "mv", "cp", "tee", "ln", "mkdir", "touch", "curl", "wget", "ssh", "scp", "rsync",
  "eval", "source", ".", "xargs", "npx", "bunx",
];
/** 常に readonly（出力リダイレクトが無いときだけ） */
export const READONLY_COMMANDS: readonly string[] = [
  "cat", "ls", "echo", "printf", "pwd", "head", "tail", "wc", "grep", "rg", "which", "type",
  "file", "stat", "du", "df", "date", "whoami", "sort", "uniq", "cut", "tr", "jq", "diff",
  "tree", "test", "[", "[[", "read", "true", "false", "cd",
];
/** 後ろに実行するコマンドを取るラッパー。値を取るオプションも書く。 */
export const WRAPPERS: Readonly<Record<string, readonly string[]>> = {
  sudo: ["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-T", "-U"],
  doas: ["-u", "-C"],
  env: ["-u", "-C", "-S"],
  time: [],
  nohup: [],
  nice: ["-n"],
  command: [],
  exec: ["-a"],
  builtin: [],
  timeout: ["-s", "-k", "--signal", "--kill-after"],
  xargs: ["-I", "-n", "-P", "-L", "-d", "-E", "-s", "-a"],
};
/** ラッパーが後続コマンドの手前にいるとき、自身が与えるリスク（無ければ影響しない） */
export const WRAPPER_RISK: Readonly<Record<string, Risk>> = {
  sudo: "danger",
  doas: "danger",
  xargs: "caution",
};
export const SHELLS: readonly string[] = ["sh", "bash", "zsh"];
export const DOWNLOADERS: readonly string[] = ["curl", "wget"];
export const NPM_LIKE: readonly string[] = ["npm", "pnpm", "yarn", "bun"];
export const NPM_CAUTION_SUBS: readonly string[] = ["install", "i", "add", "run", "exec"];
export const GIT_CAUTION_SUBS: readonly string[] = [
  "push", "commit", "merge", "rebase", "checkout", "stash", "cherry-pick",
];
export const GIT_READONLY_SUBS: readonly string[] = ["status", "log", "diff", "show", "rev-parse", "ls-files"];
export const GIT_FORCE_FLAGS: readonly string[] = ["--force", "-f", "--force-with-lease", "--force-if-includes"];
export const DOCKER_DANGER_SUBS: readonly string[] = ["rm", "rmi"];
export const DOCKER_DANGER_PAIRS: readonly (readonly [string, string])[] = [
  ["system", "prune"], ["volume", "rm"], ["container", "rm"], ["image", "rm"],
  ["container", "prune"], ["image", "prune"], ["volume", "prune"], ["network", "prune"],
];

// ---------------------------------------------------------------------------

const RANK: Record<Risk, number> = { readonly: 0, neutral: 1, caution: 2, danger: 3 };
function maxRisk(a: Risk, b: Risk): Risk {
  return RANK[a] >= RANK[b] ? a : b;
}

function baseName(word: string): string {
  const i = word.lastIndexOf("/");
  return i >= 0 && i < word.length - 1 ? word.slice(i + 1) : word;
}

function unquote(text: string): string {
  return text.replace(/\\(.)/gs, "$1").replace(/['"]/g, "");
}

/** オプション（先頭 `-`）と、その値を除いた位置引数 */
function positionals(args: string[], valueOpts: readonly string[] = []): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (valueOpts.includes(a)) {
      i++;
      continue;
    }
    if (a.startsWith("-")) continue;
    out.push(a);
  }
  return out;
}

function hasShortFlag(args: string[], letter: string): boolean {
  return args.some((a) => /^-[A-Za-z]+$/.test(a) && a.includes(letter));
}

function gitRisk(args: string[]): Risk {
  const pos = positionals(args, ["-C", "-c", "--git-dir", "--work-tree", "--namespace"]);
  const sub = pos[0];
  if (!sub) return "neutral";
  const rest = pos.slice(1);
  switch (sub) {
    case "reset":
      return args.includes("--hard") ? "danger" : "neutral";
    case "clean":
    case "restore":
      return "danger";
    case "push":
      return args.some((a) => GIT_FORCE_FLAGS.includes(a) || a.startsWith("--force-with-lease=")) ||
        hasShortFlag(args, "f")
        ? "danger"
        : "caution";
    case "branch":
      if (args.includes("-D") || (args.includes("--delete") && (args.includes("--force") || args.includes("-f")))) {
        return "danger";
      }
      if (args.some((a) => ["-d", "--delete", "-m", "-M", "--move", "-c", "-C", "--copy"].includes(a))) {
        return "caution";
      }
      return rest.length === 0 ? "readonly" : "neutral";
    case "checkout":
      return args.includes("--") ? "danger" : "caution";
    case "remote":
      if (rest.length === 0 && args.every((a) => a === "-v" || a === "-vv" || a === "--verbose" || a === "remote")) {
        return "readonly";
      }
      return rest[0] === "show" || rest[0] === "get-url" ? "readonly" : "neutral";
    default:
      if (GIT_CAUTION_SUBS.includes(sub)) return "caution";
      if (GIT_READONLY_SUBS.includes(sub)) return "readonly";
      return "neutral";
  }
}

function findRisk(args: string[]): Risk {
  if (args.includes("-delete")) return "danger";
  for (let i = 0; i < args.length; i++) {
    if (["-exec", "-execdir", "-ok", "-okdir"].includes(args[i])) {
      const next = baseName(args[i + 1] ?? "");
      return ["rm", "rmdir", "shred", "unlink"].includes(next) ? "danger" : "neutral";
    }
  }
  if (args.some((a) => ["-fprint", "-fprintf", "-fls", "-fprint0"].includes(a))) return "caution";
  return "readonly";
}

function interpreterInline(args: string[], hasHeredoc: boolean, name: string): boolean {
  if (hasHeredoc) return true;
  if (name === "deno" && args[0] === "eval") return true;
  return args.some(
    (a) => a === "--eval" || a === "--print" || (/^-[A-Za-z]{1,3}$/.test(a) && /[ceEp]/.test(a)),
  );
}

function classify(name: string, args: string[], hasHeredoc = false): Risk {
  if (DANGER_COMMANDS.includes(name) || DANGER_PREFIXES.some((p) => name.startsWith(p))) return "danger";
  if (INTERPRETERS.includes(name) && interpreterInline(args, hasHeredoc, name)) return "caution";
  if (INLINE_SHELLS.includes(name) && hasHeredoc) return "caution";
  switch (name) {
    case "git":
      return gitRisk(args);
    case "docker": {
      const pos = positionals(args, ["-H", "--host", "--context", "-c", "-l", "--log-level"]);
      if (DOCKER_DANGER_SUBS.includes(pos[0])) return "danger";
      if (DOCKER_DANGER_PAIRS.some(([a, b]) => pos[0] === a && pos[1] === b)) return "danger";
      return "neutral";
    }
    case "paseo": {
      const pos = positionals(args);
      return pos[0] === "plugin" && pos[1] === "remove" ? "danger" : "neutral";
    }
    case "find":
      return findRisk(args);
    case "sed":
      return args.some((a) => a === "--in-place" || a.startsWith("--in-place=")) || hasShortFlag(args, "i")
        ? "caution"
        : "neutral";
    case "pip":
    case "pip3":
      return positionals(args)[0] === "install" ? "caution" : "neutral";
    case "brew":
      return positionals(args)[0] === "install" ? "caution" : "neutral";
    case "env":
      return args.length === 0 ? "readonly" : "neutral";
    default:
  }
  if (NPM_LIKE.includes(name)) {
    const sub = positionals(args)[0];
    if (sub === "publish") return "danger";
    return NPM_CAUTION_SUBS.includes(sub) ? "caution" : "neutral";
  }
  if (SHELLS.includes(name)) {
    return args.some((a) => /^-[A-Za-z]*c[A-Za-z]*$/.test(a)) ? "caution" : "neutral";
  }
  if (CAUTION_COMMANDS.includes(name)) return "caution";
  if (READONLY_COMMANDS.includes(name)) return "readonly";
  return "neutral";
}

// ---------------------------------------------------------------------------
// 字句解析
// ---------------------------------------------------------------------------

type Span = [number, number];
type WordKind = "word" | "redirect" | "comment" | "heredoc" | "cont";

interface Word {
  start: number;
  end: number;
  kind: WordKind;
  redirect?: { op: string; target: string };
}

interface SegBuild {
  separator: string;
  words: Word[];
  nestedSpans: Span[];
}

interface PendingHeredoc {
  terminator: string;
  stripTabs: boolean;
  seg: SegBuild;
}

const MAX_DEPTH = 6;
const ENV_RE = /^[A-Za-z_][A-Za-z0-9_]*\+?=/;
const NUMBER_RE = /^\d+(\.\d+)?[smhd]?$/;

function emptyParsed(): ParsedCommand {
  return { segments: [], trailingSeparator: "", risk: "neutral", commands: [] };
}

export function parseShellCommand(command: string): ParsedCommand {
  try {
    return parseInternal(command, 0);
  } catch {
    const text = command.trim();
    if (!text) return emptyParsed();
    return {
      segments: [
        {
          separator: "",
          pipeStage: 0,
          tokens: [{ kind: "arg", text }],
          commandName: null,
          nested: [],
          ownRisk: "neutral",
          risk: "neutral",
        },
      ],
      trailingSeparator: "",
      risk: "neutral",
      commands: [{ name: text.split(/\s+/)[0], risk: "neutral" }],
    };
  }
}

function parseInternal(src: string, depth: number): ParsedCommand {
  const n = src.length;
  if (depth > MAX_DEPTH || !src.trim()) return emptyParsed();

  let sink: Span[] = [];

  const skipSingle = (i: number): number => {
    const j = src.indexOf("'", i + 1);
    return j < 0 ? n : j + 1;
  };
  const skipAnsiC = (i: number): number => {
    // i は `$'` の `'`
    let j = i + 1;
    while (j < n) {
      if (src[j] === "\\") j += 2;
      else if (src[j] === "'") return j + 1;
      else j++;
    }
    return n;
  };
  const skipBacktick = (i: number, record: boolean): number => {
    let j = i + 1;
    while (j < n) {
      if (src[j] === "\\") j += 2;
      else if (src[j] === "`") {
        if (record) sink.push([i + 1, j]);
        return j + 1;
      } else j++;
    }
    if (record) sink.push([i + 1, n]);
    return n;
  };
  const skipBrace = (i: number): number => {
    let d = 0;
    let j = i;
    while (j < n) {
      const c = src[j];
      if (c === "\\") j += 2;
      else if (c === "'") j = skipSingle(j);
      else if (c === '"') j = skipDouble(j, false);
      else if (c === "{") {
        d++;
        j++;
      } else if (c === "}") {
        d--;
        j++;
        if (d === 0) return j;
      } else j++;
    }
    return n;
  };
  const skipParen = (i: number, record: boolean): number => {
    let d = 0;
    let j = i;
    while (j < n) {
      const c = src[j];
      if (c === "\\") j += 2;
      else if (c === "'") j = skipSingle(j);
      else if (c === '"') j = skipDouble(j, false);
      else if (c === "`") j = skipBacktick(j, false);
      else if (c === "(") {
        d++;
        j++;
      } else if (c === ")") {
        d--;
        if (d === 0) {
          if (record) sink.push([i + 1, j]);
          return j + 1;
        }
        j++;
      } else j++;
    }
    if (record) sink.push([i + 1, n]);
    return n;
  };
  const skipDollar = (i: number, record: boolean): number => {
    // src[i] === "$"
    const nx = src[i + 1];
    if (nx === "(") return skipParen(i + 1, record && src[i + 2] !== "(");
    if (nx === "{") return skipBrace(i + 1);
    if (nx === "'") return skipAnsiC(i + 1);
    return i + 1;
  };
  function skipDouble(i: number, record: boolean): number {
    let j = i + 1;
    while (j < n) {
      const c = src[j];
      if (c === "\\") j += 2;
      else if (c === '"') return j + 1;
      else if (c === "$") j = skipDollar(j, record);
      else if (c === "`") j = skipBacktick(j, record);
      else j++;
    }
    return n;
  }

  const isBreak = (c: string): boolean =>
    c === " " || c === "\t" || c === "\n" || c === "\r" || c === ";" || c === "|" || c === "&" || c === "<" || c === ">";

  /** 単語を読む。先頭が区切り文字なら end === i を返す。 */
  const readWord = (i: number): number => {
    let j = i;
    while (j < n) {
      const c = src[j];
      if ((c === "<" || c === ">") && src[j + 1] === "(") {
        j = skipParen(j + 1, true);
        continue;
      }
      if (isBreak(c)) break;
      if (c === "\\") j += 2;
      else if (c === "'") j = skipSingle(j);
      else if (c === '"') j = skipDouble(j, true);
      else if (c === "`") j = skipBacktick(j, true);
      else if (c === "$") j = skipDollar(j, true);
      else if (c === "(") j = skipParen(j, true);
      else j++;
    }
    return Math.min(j, n);
  };

  const segs: SegBuild[] = [];
  let cur: SegBuild | null = null;
  let pendingSep = "";
  let atCmdPos = true;
  let scanPos = 0;
  let groupDepth = 0;
  let groupStart = 0;
  const pendingHeredocs: PendingHeredoc[] = [];

  const ensureCur = (): SegBuild => {
    if (!cur) {
      cur = { separator: pendingSep, words: [], nestedSpans: [] };
      pendingSep = "";
    }
    return cur;
  };
  const mergeSep = (pending: string, op: string): string => {
    if (!pending) return op;
    if (op === "\n") return pending;
    if (pending === "\n") return op;
    return pending + op;
  };
  const pushWord = (w: Word): void => {
    const seg = ensureCur();
    seg.words.push(w);
    for (const s of sink) seg.nestedSpans.push(s);
    sink = [];
  };
  const separator = (op: string, start: number, end: number): void => {
    if (groupDepth > 0) {
      // グループの中では分割せず、区切りも通常の語として残す
      if (op !== "\n") pushWord({ start, end, kind: "word" });
      atCmdPos = true;
      return;
    }
    if (cur && cur.words.length > 0) {
      segs.push(cur);
      cur = null;
      pendingSep = op;
    } else {
      pendingSep = mergeSep(pendingSep, op);
    }
    atCmdPos = true;
  };

  const readRedirect = (start: number): void => {
    let i = start;
    while (i < n && src[i] >= "0" && src[i] <= "9") i++;
    let op = "";
    const c = src[i];
    if (c === "&") {
      op = src[i + 2] === ">" ? "&>>" : "&>";
    } else if (c === ">") {
      const nx = src[i + 1];
      op = nx === ">" ? ">>" : nx === "|" ? ">|" : nx === "&" ? ">&" : ">";
    } else {
      const two = src.slice(i, i + 3);
      op = two === "<<<" ? "<<<" : two === "<<-" ? "<<-" : src[i + 1] === "<" ? "<<" : src[i + 1] === "&" ? "<&" : src[i + 1] === ">" ? "<>" : "<";
    }
 
    i += op.length;
    const opEnd = i;
    while (i < n && (src[i] === " " || src[i] === "\t")) i++;
    const tStart = i;
    const tEnd = readWord(i);
    const target = src.slice(tStart, tEnd);
    const endPos = tEnd > tStart ? tEnd : opEnd;
    const w: Word = { start, end: endPos, kind: "redirect", redirect: { op, target } };
    pushWord(w);
    atCmdPos = false;
    if ((op === "<<" || op === "<<-") && tEnd > tStart) {
      pendingHeredocs.push({ terminator: unquote(target), stripTabs: op === "<<-", seg: ensureCur() });
    }
    scanPos = endPos;
  };

  const readHeredocBodies = (from: number): number => {
    let pos = from;
    for (const h of pendingHeredocs) {
      const bodyStart = pos;
      let end = n;
      let next = n;
      let lineStart = pos;
      let found = false;
      while (lineStart <= n && lineStart < n) {
        let lineEnd = src.indexOf("\n", lineStart);
        if (lineEnd < 0) lineEnd = n;
        let line = src.slice(lineStart, lineEnd);
        if (line.endsWith("\r")) line = line.slice(0, -1);
        if (h.stripTabs) line = line.replace(/^\t+/, "");
        if (line === h.terminator) {
          end = lineEnd;
          next = lineEnd;
          found = true;
          break;
        }
        lineStart = lineEnd + 1;
      }
      if (!found) {
        end = n;
        next = n;
      }
      if (end > bodyStart) h.seg.words.push({ start: bodyStart, end, kind: "heredoc" });
      pos = next;
      // 次のヒアドキュメントの本体は、この終端行の次の行から
      if (pos < n && h !== pendingHeredocs[pendingHeredocs.length - 1]) pos += 1;
    }
    pendingHeredocs.length = 0;
    return pos;
  };

  let i = 0;
  while (i < n) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\r") {
      i++;
      continue;
    }
    if (c === "\n") {
      if (pendingHeredocs.length > 0) {
        i = readHeredocBodies(i + 1);
        if (i >= n) break;
      }
      separator("\n", i, i + 1);
      i++;
      continue;
    }
    if (c === "\\" && src[i + 1] === "\n") {
      pushWord({ start: i, end: i + 1, kind: "cont" });
      i += 2;
      continue;
    }
    if (c === "#") {
      let e = src.indexOf("\n", i);
      if (e < 0) e = n;
      pushWord({ start: i, end: e, kind: "comment" });
      i = e;
      continue;
    }
    if (c === ";") {
      separator(";", i, i + 1);
      i++;
      continue;
    }
    if (c === "&") {
      if (src[i + 1] === "&") {
        separator("&&", i, i + 2);
        i += 2;
        continue;
      }
      if (src[i + 1] === ">") {
        scanPos = i;
        readRedirect(i);
        i = Math.max(scanPos, i + 1);
        continue;
      }
      separator("&", i, i + 1);
      i++;
      continue;
    }
    if (c === "|") {
      if (src[i + 1] === "|") {
        separator("||", i, i + 2);
        i += 2;
      } else if (src[i + 1] === "&") {
        separator("|&", i, i + 2);
        i += 2;
      } else {
        separator("|", i, i + 1);
        i++;
      }
      continue;
    }
    const isProcSub = (c === "<" || c === ">") && src[i + 1] === "(";
    let fdLen = 0;
    if (c >= "0" && c <= "9") {
      let k = i;
      while (k < n && src[k] >= "0" && src[k] <= "9") k++;
      if (src[k] === "<" || src[k] === ">") fdLen = k - i;
    }
    if (!isProcSub && (c === "<" || c === ">" || fdLen > 0)) {
      scanPos = i;
      readRedirect(i);
      i = Math.max(scanPos, i + 1);
      continue;
    }
    // 通常の語
    let e = readWord(i);
    if (e <= i) e = i + 1;
    const text = src.slice(i, e);
    if (text === "{" && atCmdPos) {
      if (groupDepth === 0) groupStart = e;
      groupDepth++;
    } else if (text === "}" && groupDepth > 0) {
      groupDepth--;
      if (groupDepth === 0) sink.push([groupStart, i]);
    }
    pushWord({ start: i, end: e, kind: "word" });
    atCmdPos = false;
    i = e;
  }
  if (groupDepth > 0 && cur) (cur as SegBuild).nestedSpans.push([groupStart, n]);
  if (cur && (cur as SegBuild).words.length > 0) segs.push(cur);
  const trailingSeparator = pendingSep === "\n" ? "" : pendingSep;

  // ---- 意味付け ----
  const segments: Segment[] = [];
  let prevStage = -1;
  for (const sb of segs) {
    sb.words.sort((a, b) => a.start - b.start);
    const seg = analyze(src, sb, depth);
    seg.pipeStage = sb.separator === "|" || sb.separator === "|&" ? prevStage + 1 : 0;
    prevStage = seg.pipeStage;
    segments.push(seg);
  }

  // curl | sh のような「ダウンロードしてそのままシェルに渡す」パイプライン
  for (let k = 0; k < segments.length; k++) {
    const s = segments[k];
    if (s.pipeStage === 0) continue;
    const last = lastName(s);
    if (!last || !SHELLS.includes(last)) continue;
    for (let m = k - 1; m >= 0; m--) {
      const names = nameChain(segments[m]);
      if (names.some((nm) => DOWNLOADERS.includes(nm))) {
        s.ownRisk = "danger";
        s.risk = "danger";
        break;
      }
      if (segments[m].pipeStage === 0) break;
    }
  }

  let risk: Risk = "readonly";
  for (const s of segments) risk = maxRisk(risk, s.risk);
  // コマンドも入れ子も無い（キーワードだけ、空など）なら不明扱い
  if (!segments.some((s) => s.commandName || s.nested.length)) risk = "neutral";
  return {
    segments,
    trailingSeparator,
    risk,
    commands: segments
      .filter((s) => s.commandName)
      .map((s) => ({ name: s.commandName as string, risk: s.risk })),
  };
}

function nameChain(s: Segment): string[] {
  return (s.commandName ?? "").split(" ").filter(Boolean);
}
function lastName(s: Segment): string | null {
  const c = nameChain(s);
  return c.length ? c[c.length - 1] : null;
}

const KEYWORDS = new Set([
  "if", "then", "elif", "else", "fi", "for", "while", "until", "do", "done",
  "case", "esac", "in", "select", "function", "!", "{", "}", "time",
]);
/** この後ろの語がコマンドになるキーワード */
const KEYWORDS_BEFORE_COMMAND = new Set(["if", "then", "elif", "else", "while", "until", "do", "!", "{", "time"]);
/** 後ろにコマンドを持たないキーワード（for NAME in ... / case WORD in ...） */
const KEYWORDS_BEFORE_WORDS = new Set(["for", "select", "case", "function"]);
const GROUP_SEPARATOR_WORDS = new Set([";", "&&", "||", "|", "|&", "&"]);
/** 引数の文字列を実行する（読めない）インタープリタ */
export const INTERPRETERS: readonly string[] = ["python", "python3", "node", "ruby", "perl", "deno", "bun", "osascript"];
export const INLINE_SHELLS: readonly string[] = ["sh", "bash", "zsh", "dash"];

function stripOuterQuotes(text: string): string {
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1);
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    return text.slice(1, -1).replace(/\\(["\\$`])/g, "$1");
  }
  return text;
}

function analyze(src: string, sb: SegBuild, depth: number): Segment {
  const tokens: Token[] = [];
  const chain: number[] = []; // コマンド語の tokens 上の位置
  let expect: "cmd" | "wrapped" | "none" = "cmd";
  let wrapper = "";
  let skipValue = false;
  let outRedirect = false;
  let locked = false; // 最初のコマンド（とラッパー）が決まったあとは chain に足さない
  let sawKeywordCtx: "words" | null = null;

  for (const w of sb.words) {
    const text = src.slice(w.start, w.end);
    let kind: TokenKind;
    if (w.kind === "redirect") {
      kind = "redirect";
      const r = w.redirect;
      if (r && r.op.includes(">")) {
        const target = unquote(r.target);
        const isFd = r.op.includes("&") && /^(\d+-?|-)$/.test(target);
        if (target && !isFd && target !== "/dev/null") outRedirect = true;
      }
    } else if (w.kind === "comment") kind = "comment";
    else if (w.kind === "heredoc") kind = "heredoc";
    else if (w.kind === "cont") kind = "arg";
    else if (skipValue) {
      skipValue = false;
      kind = "arg";
    } else if (GROUP_SEPARATOR_WORDS.has(text)) {
      // { ...; ... } の中の区切り。次の語はまた命令の先頭
      kind = "arg";
      expect = "cmd";
      sawKeywordCtx = null;
    } else if (expect === "cmd" && KEYWORDS.has(text)) {
      kind = "keyword";
      if (KEYWORDS_BEFORE_WORDS.has(text)) {
        expect = "none";
        sawKeywordCtx = "words";
      } else if (!KEYWORDS_BEFORE_COMMAND.has(text)) expect = "none"; // fi done esac } in
    } else if (expect === "none" && sawKeywordCtx === "words" && text === "in") {
      kind = "keyword";
    } else if (expect !== "none" && ENV_RE.test(text)) kind = "env";
    else if (expect === "cmd" && text.startsWith("(")) {
      kind = "arg";
      expect = "none";
    } else if (expect === "cmd" && text.endsWith(")") && !text.includes("(")) {
      kind = "arg"; // case のパターン `a)`
    } else if (expect === "wrapped" && (text.startsWith("-") || NUMBER_RE.test(text))) {
      kind = "arg";
      if (WRAPPERS[wrapper]?.includes(text)) skipValue = true;
    } else if (expect !== "none") {
      kind = "command";
      if (!locked) chain.push(tokens.length);
      const nm = baseName(unquote(text));
      if (nm in WRAPPERS) {
        expect = "wrapped";
        wrapper = nm;
      } else {
        expect = "none";
        locked = true;
      }
    } else kind = /['"]/.test(text) ? "string" : "arg";
    tokens.push({ kind, text });
  }

  const names = chain.map((idx) => baseName(unquote(tokens[idx].text)));
  const lastIdx = chain.length ? chain[chain.length - 1] : -1;
  const args: string[] = [];
  const argTokens: Token[] = [];
  for (let k = lastIdx + 1; k < tokens.length && lastIdx >= 0; k++) {
    if (tokens[k].kind === "arg" || tokens[k].kind === "string") {
      if (tokens[k].text !== "\\") {
        args.push(unquote(tokens[k].text));
        argTokens.push(tokens[k]);
      }
    }
  }
  const hasHeredoc = tokens.some((t) => t.kind === "heredoc");

  // コマンドを持たないセグメント（キーワードだけ・代入だけなど）は何も上げ下げしない
  let ownRisk: Risk = "readonly";
  if (names.length > 0) {
    names.forEach((nm, idx) => {
      if (idx === names.length - 1) ownRisk = maxRisk(ownRisk, classify(nm, args, hasHeredoc));
      else ownRisk = maxRisk(ownRisk, WRAPPER_RISK[nm] ?? "readonly");
    });
  }
  if (outRedirect && RANK[ownRisk] < RANK.caution) ownRisk = "caution";

  // 入れ子のコマンド
  const nested: NestedCommand[] = [];
  let risk: Risk = ownRisk;
  const addInner = (inner: ParsedCommand): void => {
    for (const s of inner.segments) {
      if (s.commandName) nested.push({ name: s.commandName, risk: s.ownRisk });
      for (const x of s.nested) nested.push(x);
    }
    if (inner.segments.length) risk = maxRisk(risk, inner.risk);
  };
  for (const [a, b] of sb.nestedSpans) addInner(parseInternal(src.slice(a, b), depth + 1));

  // `sh -c '...'` / `eval '...'`: 文字列の中身をスクリプトとして読む
  const last = names.length ? names[names.length - 1] : "";
  let script: string | null = null;
  if (INLINE_SHELLS.includes(last)) {
    const flag = argTokens.findIndex((t) => /^-[A-Za-z]*c[A-Za-z]*$/.test(unquote(t.text)));
    if (flag >= 0 && argTokens[flag + 1]) script = stripOuterQuotes(argTokens[flag + 1].text);
  } else if (last === "eval" && argTokens.length) {
    script = argTokens.map((t) => stripOuterQuotes(t.text)).join(" ");
  }
  if (script !== null) {
    const before = nested.length;
    addInner(parseInternal(script, depth + 1));
    risk = maxRisk(risk, "caution");
    // ダウンロードしたものをそのまま実行する
    if (nested.slice(before).some((x) => DOWNLOADERS.includes(x.name.split(" ").pop() ?? ""))) risk = "danger";
  }

  return {
    separator: sb.separator,
    pipeStage: 0,
    tokens,
    commandName: names.length ? names.join(" ") : null,
    nested,
    ownRisk,
    risk,
  };
}
