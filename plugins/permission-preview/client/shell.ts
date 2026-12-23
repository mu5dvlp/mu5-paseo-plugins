// シェルコマンドを「1 コマンド 1 行」に分解し、リスクを推定する純粋なパーサ。
// import は一切無い（Node 単体でテストできる）。例外は投げない。
//
// 方針: トークンは必ず元の文字列のスライスにする。区切り文字と全トークンのテキストを
// 連結すると、元の文字列の空白以外の文字が 1 つも欠けない（カードは何も隠さない）。

export type Risk = "danger" | "caution" | "neutral" | "readonly";
export type TokenKind =
  | "command"
  | "keyword"
  | "funcdef"
  | "env"
  | "string"
  | "redirect"
  | "comment"
  | "heredoc"
  | "arg";
export type PartKind = TokenKind | "separator" | "punct";

/** トークンの一部（`$( )` の中など）。連結するとトークンの text に空白込みで一致する。 */
export interface Part {
  kind: PartKind;
  text: string;
  /** command のときのそのコマンド自身のリスク */
  risk?: Risk;
}

export interface Token {
  kind: TokenKind;
  text: string;
  /** 元の文字列での位置 */
  start: number;
  end: number;
  /** command のとき、そのコマンド自身のリスク（入れ子は含まない） */
  risk?: Risk;
  /** `$( )` / バッククォート / `<( )` / `-c` の文字列を含むとき、中身を分けた Part 列 */
  parts?: Part[];
  /** parts の中にあるコマンド（要約チップ用。内部用） */
  innerCommands?: Chip[];
}

export interface NestedCommand {
  name: string;
  risk: Risk;
}

export interface Chip {
  name: string;
  risk: Risk;
  /** `$( )` や `-c` の文字列の中から見つかったもの */
  nested: boolean;
}

export interface Atom {
  start: number;
  end: number;
  kind: PartKind;
  text: string;
  risk?: Risk;
  parts?: Part[];
}

export interface Segment {
  /** この行の直前の区切り（`&&` `||` `;` `|` `|&` `&` `\n`）。先頭は空文字。 */
  separator: string;
  /** パイプラインの何段目か。0 = 先頭（または単独）。 */
  pipeStage: number;
  /** `{ }` / `( )` / 関数本体の中なら 1 以上（入れ子ごとに +1） */
  depth: number;
  tokens: Token[];
  /** コマンド語（ラッパー込み）の tokens 上の位置 */
  commandTokens: number[];
  /** コマンド名（ラッパーがあれば `sudo rm` のように連結）。無ければ null。 */
  commandName: string | null;
  /** `$( )` / バッククォート / `-c` の文字列の中にあるコマンド */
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
  /** ソース順のコマンド名とリスク（要約チップ用）。置換や `-c` の中のものも含む。 */
  commands: Chip[];
  /** 区切りとトークンをソース順に並べたもの（入れ子の Part 化に使う。内部用） */
  atoms: Atom[];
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
  // シェル自身にしか効かない組み込み
  "export", "local", "declare", "typeset", "readonly", "unset", "set", "shift", "break", "continue",
  "return", "exit", ":", "wait", "sleep",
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
// 部分文字列の走査（引用符・エスケープを考慮して読み飛ばす）
// ---------------------------------------------------------------------------

function skipSingleQ(t: string, i: number): number {
  const j = t.indexOf("'", i + 1);
  return j < 0 ? t.length : j + 1;
}
/** i は `$'` の `'` */
function skipAnsiCQ(t: string, i: number): number {
  let j = i + 1;
  while (j < t.length) {
    if (t[j] === "\\") j += 2;
    else if (t[j] === "'") return j + 1;
    else j++;
  }
  return t.length;
}
function matchBacktick(t: string, i: number): number {
  let j = i + 1;
  while (j < t.length) {
    if (t[j] === "\\") j += 2;
    else if (t[j] === "`") return j;
    else j++;
  }
  return -1;
}
function skipBacktickQ(t: string, i: number): number {
  const m = matchBacktick(t, i);
  return m < 0 ? t.length : m + 1;
}
function skipBraceQ(t: string, i: number): number {
  let d = 0;
  let j = i;
  while (j < t.length) {
    const c = t[j];
    if (c === "\\") j += 2;
    else if (c === "'") j = skipSingleQ(t, j);
    else if (c === '"') j = skipDoubleQ(t, j);
    else if (c === "{") {
      d++;
      j++;
    } else if (c === "}") {
      d--;
      j++;
      if (d === 0) return j;
    } else j++;
  }
  return t.length;
}
/** `(` の位置 i に対応する `)` の位置。閉じていなければ -1。 */
function matchParen(t: string, i: number): number {
  let d = 0;
  let j = i;
  while (j < t.length) {
    const c = t[j];
    if (c === "\\") j += 2;
    else if (c === "'") j = skipSingleQ(t, j);
    else if (c === '"') j = skipDoubleQ(t, j);
    else if (c === "`") j = skipBacktickQ(t, j);
    else if (c === "(") {
      d++;
      j++;
    } else if (c === ")") {
      d--;
      if (d === 0) return j;
      j++;
    } else j++;
  }
  return -1;
}
function skipParenQ(t: string, i: number): number {
  const m = matchParen(t, i);
  return m < 0 ? t.length : m + 1;
}
function skipDollarQ(t: string, i: number): number {
  const nx = t[i + 1];
  if (nx === "(") return skipParenQ(t, i + 1);
  if (nx === "{") return skipBraceQ(t, i + 1);
  if (nx === "'") return skipAnsiCQ(t, i + 1);
  return i + 1;
}
function skipDoubleQ(t: string, i: number): number {
  let j = i + 1;
  while (j < t.length) {
    const c = t[j];
    if (c === "\\") j += 2;
    else if (c === '"') return j + 1;
    else if (c === "$") j = skipDollarQ(t, j);
    else if (c === "`") j = skipBacktickQ(t, j);
    else j++;
  }
  return t.length;
}

interface Sub {
  start: number;
  end: number;
  innerStart: number;
  innerEnd: number;
}

/**
 * 語の中のコマンド置換 `$( )`、バッククォート、プロセス置換 `<( )` `>( )` を探す。
 * `$(( ))`（算術展開）と単一引用符の中は対象外。`${x:-$(...)}` や二重引用符の中は対象。
 */
function findSubstitutions(t: string): Sub[] {
  const out: Sub[] = [];
  const n = t.length;
  let inDouble = false;
  let i = 0;
  while (i < n) {
    const c = t[i];
    if (c === "\\") {
      i += 2;
    } else if (!inDouble && c === "'") {
      i = skipSingleQ(t, i);
    } else if (c === '"') {
      inDouble = !inDouble;
      i++;
    } else if (!inDouble && c === "$" && t[i + 1] === "'") {
      i = skipAnsiCQ(t, i + 1);
    } else if (c === "$" && t[i + 1] === "(") {
      if (t[i + 2] === "(") {
        i = skipParenQ(t, i + 1); // 算術展開
      } else {
        const m = matchParen(t, i + 1);
        const end = m < 0 ? n : m + 1;
        out.push({ start: i, end, innerStart: i + 2, innerEnd: m < 0 ? n : m });
        i = end;
      }
    } else if (c === "`") {
      const m = matchBacktick(t, i);
      const end = m < 0 ? n : m + 1;
      out.push({ start: i, end, innerStart: i + 1, innerEnd: m < 0 ? n : m });
      i = end;
    } else if (!inDouble && (c === "<" || c === ">") && t[i + 1] === "(") {
      const m = matchParen(t, i + 1);
      const end = m < 0 ? n : m + 1;
      out.push({ start: i, end, innerStart: i + 2, innerEnd: m < 0 ? n : m });
      i = end;
    } else i++;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 字句解析
// ---------------------------------------------------------------------------

type WordKind = "word" | "redirect" | "comment" | "heredoc" | "cont";

interface Word {
  start: number;
  end: number;
  kind: WordKind;
  redirect?: { op: string; target: string };
  /** 引用符なしのヒアドキュメント（本体で `$( )` が展開される） */
  expand?: boolean;
}

interface SegBuild {
  separator: string;
  words: Word[];
  depth: number;
}

interface PendingHeredoc {
  terminator: string;
  stripTabs: boolean;
  quoted: boolean;
  seg: SegBuild;
}

const MAX_DEPTH = 6;
const ENV_RE = /^[A-Za-z_][A-Za-z0-9_]*\+?=/;
const NUMBER_RE = /^\d+(\.\d+)?[smhd]?$/;
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_:.-]*$/;
const FUNCDEF_RE = /^[A-Za-z_][A-Za-z0-9_:.-]*\s*\(\s*\)$/;
const PARENS_RE = /^\(\s*\)$/;

function emptyParsed(): ParsedCommand {
  return { segments: [], trailingSeparator: "", risk: "neutral", commands: [], atoms: [] };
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
          depth: 0,
          tokens: [{ kind: "arg", text, start: 0, end: command.length }],
          commandTokens: [],
          commandName: null,
          nested: [],
          ownRisk: "neutral",
          risk: "neutral",
        },
      ],
      trailingSeparator: "",
      risk: "neutral",
      commands: [],
      atoms: [],
    };
  }
}

function parseInternal(src: string, depth: number): ParsedCommand {
  const n = src.length;
  if (depth > MAX_DEPTH || !src.trim()) return emptyParsed();

  const segs: SegBuild[] = [];
  const sepAtoms: Atom[] = [];
  const stack: ("brace" | "paren")[] = [];
  let cur: SegBuild | null = null;
  let pendingSep = "";
  let atCmdPos = true;
  let scanPos = 0;
  let level = 0;
  let funcNameNext = false;
  const pendingHeredocs: PendingHeredoc[] = [];
  const parenTop = (): boolean => stack.length > 0 && stack[stack.length - 1] === "paren";

  const isBreak = (c: string): boolean =>
    c === " " || c === "\t" || c === "\n" || c === "\r" || c === ";" || c === "|" || c === "&" || c === "<" || c === ">";

  /** 単語を読む。先頭が区切り文字なら end === i を返す。 */
  const readWord = (i: number): number => {
    let j = i;
    while (j < n) {
      const c = src[j];
      if ((c === "<" || c === ">") && src[j + 1] === "(") {
        j = skipParenQ(src, j + 1);
        continue;
      }
      if (isBreak(c)) break;
      if (c === ")" && parenTop()) break;
      if (c === "\\") j += 2;
      else if (c === "'") j = skipSingleQ(src, j);
      else if (c === '"') j = skipDoubleQ(src, j);
      else if (c === "`") j = skipBacktickQ(src, j);
      else if (c === "$") j = skipDollarQ(src, j);
      else if (c === "(") j = skipParenQ(src, j);
      else j++;
    }
    return Math.min(j, n);
  };

  const ensureCur = (): SegBuild => {
    if (!cur) {
      cur = { separator: pendingSep, words: [], depth: level };
      pendingSep = "";
    }
    return cur;
  };
  const closeRow = (): void => {
    if (cur && (cur as SegBuild).words.length > 0) segs.push(cur);
    cur = null;
  };
  const mergeSep = (pending: string, op: string): string => {
    if (!pending) return op;
    if (op === "\n") return pending;
    if (pending === "\n") return op;
    return pending + op;
  };
  const pushWord = (w: Word): void => {
    ensureCur().words.push(w);
  };
  const separator = (op: string, start: number, end: number): void => {
    if (op !== "\n") sepAtoms.push({ start, end, kind: "separator", text: op });
    if (cur && (cur as SegBuild).words.length > 0) {
      closeRow();
      pendingSep = op;
    } else {
      pendingSep = mergeSep(pendingSep, op);
    }
    atCmdPos = true;
  };
  /** `{` / `(`: この行で区切り、中のコマンドは 1 段深い行にする */
  const openGroup = (kind: "brace" | "paren", start: number, end: number): void => {
    pushWord({ start, end, kind: "word" });
    closeRow();
    pendingSep = "";
    stack.push(kind);
    level++;
    atCmdPos = true;
  };
  /** `}` / `)`: 1 段戻した行に置く。後ろのリダイレクトもこの行に付く */
  const closeGroup = (start: number, end: number): void => {
    closeRow();
    stack.pop();
    level = Math.max(0, level - 1);
    pushWord({ start, end, kind: "word" });
    atCmdPos = false;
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
      op =
        two === "<<<" ? "<<<" : two === "<<-" ? "<<-" : src[i + 1] === "<" ? "<<" : src[i + 1] === "&" ? "<&" : src[i + 1] === ">" ? "<>" : "<";
    }
    i += op.length;
    const opEnd = i;
    while (i < n && (src[i] === " " || src[i] === "\t")) i++;
    const tStart = i;
    const tEnd = readWord(i);
    const target = src.slice(tStart, tEnd);
    const endPos = tEnd > tStart ? tEnd : opEnd;
    pushWord({ start, end: endPos, kind: "redirect", redirect: { op, target } });
    atCmdPos = false;
    if ((op === "<<" || op === "<<-") && tEnd > tStart) {
      pendingHeredocs.push({
        terminator: unquote(target),
        stripTabs: op === "<<-",
        quoted: /['"\\]/.test(target),
        seg: ensureCur(),
      });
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
      while (lineStart < n) {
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
      if (end > bodyStart) h.seg.words.push({ start: bodyStart, end, kind: "heredoc", expand: !h.quoted });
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
    // サブシェル `( ... )`（`((` 算術コマンドと `()` は通常の語として読む）
    if (c === "(" && atCmdPos && src[i + 1] !== "(" && !/^\(\s*\)/.test(src.slice(i, i + 64))) {
      openGroup("paren", i, i + 1);
      i++;
      continue;
    }
    if (c === ")" && parenTop()) {
      closeGroup(i, i + 1);
      i++;
      continue;
    }
    // 通常の語
    let e = readWord(i);
    if (e <= i) e = i + 1;
    const text = src.slice(i, e);
    const wasCmd = atCmdPos;
    const prev = cur && (cur as SegBuild).words.length > 0 ? (cur as SegBuild).words : null;
    const prevText = prev ? src.slice(prev[prev.length - 1].start, prev[prev.length - 1].end) : "";
    if (text === "{" && wasCmd) {
      openGroup("brace", i, e);
      i = e;
      continue;
    }
    if (text === "}" && wasCmd && stack.length > 0 && stack[stack.length - 1] === "brace") {
      closeGroup(i, e);
      i = e;
      continue;
    }
    pushWord({ start: i, end: e, kind: "word" });
    atCmdPos = false;
    // 関数定義の見出しの後ろは、本体の `{` / `(` が命令の先頭になる
    if (wasCmd && text === "function") funcNameNext = true;
    else if (funcNameNext) {
      funcNameNext = false;
      atCmdPos = true;
    } else if (wasCmd && FUNCDEF_RE.test(text)) atCmdPos = true;
    else if (PARENS_RE.test(text) && NAME_RE.test(prevText) && prev && prev.length <= 2) atCmdPos = true;
    i = e;
  }
  closeRow();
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
      if (nameChain(segments[m]).some((nm) => DOWNLOADERS.includes(nm))) {
        bumpOwnRisk(s, "danger");
        break;
      }
      if (segments[m].pipeStage === 0) break;
    }
  }

  // 同じ入力で定義した関数の呼び出しは、本体のリスクの最大値を持つ
  const fnRisk = new Map<string, Risk>();
  for (let k = 0; k < segments.length; k++) {
    const seg = segments[k];
    const fd = seg.tokens.find((t) => t.kind === "funcdef");
    if (fd) {
      const name = fd.text.match(/^[A-Za-z_][A-Za-z0-9_:.-]*/)?.[0];
      if (name) {
        let r: Risk = "readonly";
        for (let m = k + 1; m < segments.length && segments[m].depth > seg.depth; m++) r = maxRisk(r, segments[m].risk);
        fnRisk.set(name, r);
      }
      continue;
    }
    const last = lastName(seg);
    if (last && fnRisk.has(last)) {
      // 関数名は未知のコマンドではない。呼び出しのリスクは本体のリスクそのもの
      const body = fnRisk.get(last) as Risk;
      const hadNested = RANK[seg.risk] > RANK[seg.ownRisk];
      const own = RANK[seg.ownRisk] >= RANK.caution ? maxRisk(seg.ownRisk, body) : body;
      seg.risk = hadNested ? maxRisk(own, seg.risk) : own;
      seg.ownRisk = own;
      for (const idx of seg.commandTokens) seg.tokens[idx].risk = own;
    }
  }

  let risk: Risk = "readonly";
  for (const s of segments) risk = maxRisk(risk, s.risk);
  // コマンドも入れ子も無い（キーワードだけ、空など）なら不明扱い
  if (!segments.some((s) => s.commandName || s.nested.length)) risk = "neutral";

  // 要約チップ（ソース順）と、色分け用の atom 列
  const commands: Chip[] = [];
  const atoms: Atom[] = [...sepAtoms];
  for (const seg of segments) {
    seg.tokens.forEach((t, idx) => {
      if (seg.commandName && seg.commandTokens[0] === idx) commands.push({ name: seg.commandName, risk: seg.ownRisk, nested: false });
      if (t.innerCommands) for (const c of t.innerCommands) commands.push({ ...c, nested: true });
      atoms.push({ start: t.start, end: t.end, kind: t.kind, text: t.text, risk: t.risk, parts: t.parts });
    });
  }
  atoms.sort((a, b) => a.start - b.start);
  return { segments, trailingSeparator, risk, commands, atoms };
}

function bumpOwnRisk(seg: Segment, risk: Risk): void {
  seg.ownRisk = maxRisk(seg.ownRisk, risk);
  seg.risk = maxRisk(seg.risk, risk);
  for (const idx of seg.commandTokens) seg.tokens[idx].risk = seg.ownRisk;
}

function nameChain(s: Segment): string[] {
  return (s.commandName ?? "").split(" ").filter(Boolean);
}
function lastName(s: Segment): string | null {
  const c = nameChain(s);
  return c.length ? c[c.length - 1] : null;
}

/** 解析結果を、元の文字列と同じ並びの Part 列にする（空白は間に挟む）。連結すると text に一致する。 */
function atomsToParts(inner: ParsedCommand, text: string): Part[] {
  const out: Part[] = [];
  let pos = 0;
  for (const a of inner.atoms) {
    if (a.start < pos) continue;
    if (a.start > pos) out.push({ kind: "arg", text: text.slice(pos, a.start) });
    if (a.parts) out.push(...a.parts);
    else out.push({ kind: a.kind, text: a.text, ...(a.risk ? { risk: a.risk } : {}) });
    pos = a.end;
  }
  if (pos < text.length) out.push({ kind: "arg", text: text.slice(pos) });
  return out;
}

function chipsOf(inners: ParsedCommand[]): Chip[] {
  return inners.flatMap((p) => p.commands).map((c) => ({ ...c, nested: true }));
}

/** 語の中の置換を Part 列にする。置換が無ければ null。 */
function substitutionParts(
  text: string,
  base: PartKind,
  depth: number,
): { parts: Part[]; inner: ParsedCommand[] } | null {
  const subs = findSubstitutions(text);
  if (subs.length === 0) return null;
  const parts: Part[] = [];
  const inner: ParsedCommand[] = [];
  let pos = 0;
  for (const s of subs) {
    if (s.start > pos) parts.push({ kind: base, text: text.slice(pos, s.start) });
    parts.push({ kind: "punct", text: text.slice(s.start, s.innerStart) });
    const innerText = text.slice(s.innerStart, s.innerEnd);
    const p = parseInternal(innerText, depth + 1);
    inner.push(p);
    parts.push(...atomsToParts(p, innerText));
    if (s.end > s.innerEnd) parts.push({ kind: "punct", text: text.slice(s.innerEnd, s.end) });
    pos = s.end;
  }
  if (pos < text.length) parts.push({ kind: base, text: text.slice(pos) });
  return { parts: parts.filter((p) => p.text.length > 0), inner };
}

const KEYWORDS = new Set([
  "if", "then", "elif", "else", "fi", "for", "while", "until", "do", "done",
  "case", "esac", "in", "select", "function", "!", "{", "}", "(", ")", "time",
]);
/** この後ろの語がコマンドになるキーワード */
const KEYWORDS_BEFORE_COMMAND = new Set(["if", "then", "elif", "else", "while", "until", "do", "!", "{", "(", "time"]);
/** 後ろにコマンドを持たないキーワード（for NAME in ... / case WORD in） */
const KEYWORDS_BEFORE_WORDS = new Set(["for", "select", "case"]);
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
  let dynamic = false; // コマンド位置が `$(...)` など（実行されるものが読めない）
  let kwCtx: "words" | null = null;
  let fn: 0 | 1 | 2 = 0; // 関数定義の見出しの途中

  const words = sb.words;
  for (let wi = 0; wi < words.length; wi++) {
    const w = words[wi];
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
    } else {
      if (fn === 2 && !PARENS_RE.test(text)) fn = 0;
      const next = words[wi + 1];
      const nextText = next && next.kind === "word" ? src.slice(next.start, next.end) : "";
      if (fn === 1) {
        kind = "funcdef"; // function NAME
        fn = FUNCDEF_RE.test(text) ? 0 : 2;
        expect = "cmd";
      } else if (fn === 2) {
        kind = "funcdef"; // ()
        fn = 0;
      } else if (expect === "cmd" && text === "function") {
        kind = "keyword";
        fn = 1;
      } else if (expect === "cmd" && FUNCDEF_RE.test(text)) {
        kind = "funcdef"; // NAME()
      } else if (expect === "cmd" && NAME_RE.test(text) && PARENS_RE.test(nextText)) {
        kind = "funcdef"; // NAME ()
        fn = 2;
      } else if (expect === "cmd" && KEYWORDS.has(text)) {
        kind = "keyword";
        if (KEYWORDS_BEFORE_WORDS.has(text)) {
          expect = "none";
          kwCtx = "words";
        } else if (!KEYWORDS_BEFORE_COMMAND.has(text)) expect = "none"; // fi done esac } ) in
      } else if (expect === "none" && kwCtx === "words" && text === "in") {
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
        if (findSubstitutions(text).length > 0) {
          kind = "arg"; // `$(cmd)` 自体がコマンド位置: 実行されるものは読めない
          dynamic = true;
          expect = "none";
        } else {
          kind = "command";
          chain.push(tokens.length);
          const nm = baseName(unquote(text));
          if (nm in WRAPPERS) {
            expect = "wrapped";
            wrapper = nm;
          } else expect = "none";
        }
      } else kind = /['"]/.test(text) ? "string" : "arg";
    }
    tokens.push({ kind, text, start: w.start, end: w.end });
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
  let ownRisk: Risk = dynamic && names.length === 0 ? "neutral" : "readonly";
  if (names.length > 0) {
    names.forEach((nm, idx) => {
      if (idx === names.length - 1) ownRisk = maxRisk(ownRisk, classify(nm, args, hasHeredoc));
      else ownRisk = maxRisk(ownRisk, WRAPPER_RISK[nm] ?? "readonly");
    });
  }
  if (outRedirect && RANK[ownRisk] < RANK.caution) ownRisk = "caution";

  // `sh -c '...'` / `eval '...'`: 文字列の中身をスクリプトとして読む
  const last = names.length ? names[names.length - 1] : "";
  let scriptToken: Token | null = null;
  let scriptText: string | null = null;
  if (INLINE_SHELLS.includes(last)) {
    const flag = argTokens.findIndex((t) => /^-[A-Za-z]*c[A-Za-z]*$/.test(unquote(t.text)));
    if (flag >= 0 && argTokens[flag + 1]) {
      scriptToken = argTokens[flag + 1];
      scriptText = stripOuterQuotes(scriptToken.text);
    }
  } else if (last === "eval" && argTokens.length) {
    if (argTokens.length === 1) {
      scriptToken = argTokens[0];
      scriptText = stripOuterQuotes(scriptToken.text);
    } else scriptText = argTokens.map((t) => stripOuterQuotes(t.text)).join(" ");
  }

  const nested: NestedCommand[] = [];
  let risk: Risk = ownRisk;
  const absorb = (inners: ParsedCommand[]): void => {
    for (const p of inners) {
      for (const c of p.commands) nested.push({ name: c.name, risk: c.risk });
      if (p.commands.length > 0 || RANK[p.risk] >= RANK.caution) risk = maxRisk(risk, p.risk);
    }
  };

  // トークン内の置換（`$( )` / バッククォート / `<( )`）とヒアドキュメント本体の展開
  tokens.forEach((t, idx) => {
    if (t === scriptToken) return;
    const w = words[idx];
    const base: PartKind | null =
      t.kind === "arg" || t.kind === "string" || t.kind === "env" || t.kind === "redirect"
        ? t.kind
        : t.kind === "heredoc" && w.expand
          ? "heredoc"
          : null;
    if (!base) return;
    const r = substitutionParts(t.text, base, depth);
    if (!r) return;
    t.parts = r.parts;
    t.innerCommands = chipsOf(r.inner);
    absorb(r.inner);
  });

  if (scriptToken && scriptText !== null) {
    const raw = scriptToken.text;
    const quoted = raw.length >= 2 && (raw[0] === "'" || raw[0] === '"') && raw[raw.length - 1] === raw[0];
    const body = quoted ? raw.slice(1, -1) : raw;
    const p = parseInternal(body, depth + 1);
    scriptToken.parts = quoted
      ? [{ kind: "punct", text: raw[0] }, ...atomsToParts(p, body), { kind: "punct", text: raw[0] }]
      : atomsToParts(p, body);
    scriptToken.innerCommands = chipsOf([p]);
    absorb([p]);
  } else if (scriptText !== null) {
    absorb([parseInternal(scriptText, depth + 1)]);
  }
  if (scriptText !== null) {
    risk = maxRisk(risk, "caution");
    // ダウンロードしたものをそのまま実行する
    if (nested.some((x) => DOWNLOADERS.includes(x.name.split(" ").pop() ?? ""))) risk = "danger";
  }

  for (const idx of chain) tokens[idx].risk = ownRisk;
  return {
    separator: sb.separator,
    pipeStage: 0,
    depth: sb.depth,
    tokens,
    commandTokens: chain,
    commandName: names.length ? names.join(" ") : null,
    nested,
    ownRisk,
    risk,
  };
}
