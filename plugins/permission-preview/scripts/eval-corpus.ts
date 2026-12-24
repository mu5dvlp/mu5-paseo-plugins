// 実コマンドのコーパスで client/shell.ts を mvdan/sh（参照パーサ）と突き合わせて測る。
// 使い方: node --experimental-strip-types scripts/eval-corpus.ts --corpus <jsonl> --oracle <dir> [--out <dir>]
// <dir> は node_modules/mvdan-sh を持つディレクトリ（プラグインの依存には入れない）。
// 出力に含むコマンド本文は mask() を通すが、個人のデータなのでリポジトリには置かない。
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { parseShellCommand, WRAPPERS, type ParsedCommand, type Risk } from "../client/shell.ts";
import { losesCharacters, tokenViolations } from "./invariants.ts";

const NORMALIZATION = [
  "ours: ParsedCommand.commands in order; a wrapper chain ('sudo rm', 'timeout git') is reduced to its first word, which is what the oracle reports.",
  "ours: '[[' and '((...' chips are dropped (the oracle models them as TestClause / ArithmCmd, not commands).",
  "both: base name of the unquoted word (/bin/rm -> rm, \\rm -> rm).",
  "oracle: CallExpr first word when it is literal (bare, or quotes containing only literal text), plus DeclClause variants (export/local/declare/readonly/typeset), which mvdan does not model as CallExpr.",
  "oracle: a call whose first word is not literal ($CLI, \"$D\"/bin/x) is skipped, and one matching chip of ours is removed too (counted as 'dynamic').",
  "ours-only names from a -c / eval / ssh string, a shell heredoc, or a command given as arguments (find -exec, docker run, npx) are removed and counted as 'inline extra', not spurious (the oracle does not look there).",
  "ours-only names from an unquoted heredoc body ARE spurious: the oracle does parse $( ) and backticks there. The 'lenient' line also excuses them.",
  "order: oracle order is AST walk order, emitted at the position of the command word (so 'X=$(a) b' is a,b).",
];

// ---- 引数 ----
function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const corpusPath = arg("corpus");
const oracleDir = arg("oracle");
const outDir = arg("out");
if (!corpusPath || !oracleDir) {
  console.error("usage: eval-corpus.ts --corpus <jsonl> --oracle <dir with node_modules/mvdan-sh> [--out <dir>]");
  process.exit(2);
}
const sh: any = createRequire(join(resolve(oracleDir), "package.json"))("mvdan-sh");
const syntax: any = sh.syntax;
const oracleParser: any = syntax.NewParser();

// ---- 共通 ----
const unquote = (t: string) => t.replace(/\\(.)/gs, "$1").replace(/['"]/g, "");
function baseName(w: string): string {
  const i = w.lastIndexOf("/");
  return i >= 0 && i < w.length - 1 ? w.slice(i + 1) : w;
}

function mask(text: string): string {
  return text
    .replace(/\b(ghp_|gho_|ghu_|ghs_|ghr_|github_pat_|sk-|xox[abprs]-)[A-Za-z0-9_-]+/g, "***")
    .replace(/((?:TOKEN|KEY|SECRET|PASSWORD|PASSWD)["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s"';|&]+)/gi, "$1***")
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, "$1 ***")
    .replace(/[A-Za-z0-9+=]{32,}/g, "***")
    .replace(/[A-Za-z0-9+/=_-]{32,}/g, (run) =>
      run.split(/[/_-]/).some((s) => s.length >= 16 && /[a-z]/.test(s) && /[A-Z]/.test(s) && /\d/.test(s)) ? "***" : run,
    )
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "***@***");
}
const clip = (t: string, n: number) => {
  const m = mask(t);
  return m.length > n ? `${m.slice(0, n)}…` : m;
};

// ---- 参照パーサ ----
interface Call {
  name: string;
  literal: boolean;
  /** AST の DeclClause（export など） */
  decl: boolean;
  args: string[];
}
interface Oracle {
  ok: boolean;
  calls: Call[];
  funcs: string[];
  /** 文（Stmt）ごとのソース片。最小の食い違いを探すのに使う */
  stmts: { start: number; end: number; text: string }[];
}

function literalOf(word: any): string | null {
  let out = "";
  for (const part of word.Parts) {
    const t = syntax.NodeType(part);
    if (t === "Lit") out += unquote(part.Value);
    else if (t === "SglQuoted" && !part.Dollar) out += part.Value;
    else if (t === "DblQuoted" && !part.Dollar && part.Parts.every((p: any) => syntax.NodeType(p) === "Lit")) {
      out += part.Parts.map((p: any) => p.Value).join("");
    } else return null;
  }
  return out;
}

function runOracle(src: string): Oracle {
  const res: Oracle = { ok: false, calls: [], funcs: [], stmts: [] };
  const bytes = Buffer.from(src, "utf8"); // mvdan の Offset はバイト単位
  const slice = (n: any) => bytes.subarray(n.Pos().Offset(), n.End().Offset()).toString("utf8");
  try {
    const file = oracleParser.Parse(src, "cmd");
    const pending = new Map<number, Call>(); // コマンド語の位置 -> Call（語を訪れた順に並べる）
    syntax.Walk(file, (node: any) => {
      if (!node) return true;
      const type = syntax.NodeType(node);
      if (type === "CallExpr" && node.Args.length > 0) {
        const first = node.Args[0];
        const lit = literalOf(first);
        pending.set(first.Pos().Offset(), {
          name: baseName(lit ?? unquote(slice(first))),
          literal: lit !== null,
          decl: false,
          args: Array.from(node.Args as any[]).slice(1).map((a: any) => unquote(slice(a))),
        });
      } else if (type === "Word") {
        const off = node.Pos().Offset();
        const call = pending.get(off);
        if (call) {
          res.calls.push(call);
          pending.delete(off);
        }
      } else if (type === "DeclClause") {
        res.calls.push({ name: node.Variant.Value, literal: true, decl: true, args: [] });
      } else if (type === "FuncDecl") res.funcs.push(node.Name.Value);
      else if (type === "Stmt") {
        const start = node.Pos().Offset();
        const end = node.End().Offset();
        res.stmts.push({ start, end, text: bytes.subarray(start, end).toString("utf8") });
      }
      return true;
    });
    res.ok = true;
  } catch {
    // パース失敗（zsh だけの構文など）
  }
  return res;
}

// ---- 私たちのパーサ ----
interface Ours {
  name: string;
  full: string;
  origin: "main" | "inline" | "heredoc";
}

/** チップに、由来の印を付ける。parser の via（文字列の中・引数のコマンド）と、ヒアドキュメント本体の置換 */
function ourNames(p: ParsedCommand): Ours[] {
  const heredoc: string[] = [];
  for (const seg of p.segments) {
    for (const t of seg.tokens) {
      if (t.kind === "heredoc") heredoc.push(...(t.innerCommands ?? []).filter((c) => !c.via).map((c) => c.name));
    }
  }
  const out: Ours[] = p.commands.map((c) => ({ name: c.name, full: c.name, origin: c.via ? "inline" : "main" }));
  for (const name of heredoc) {
    for (let i = out.length - 1; i >= 0; i--) {
      if (p.commands[i].nested && out[i].origin === "main" && out[i].full === name) {
        out[i].origin = "heredoc";
        break;
      }
    }
  }
  for (const o of out) {
    const first = o.full.split(" ")[0];
    if (Object.hasOwn(WRAPPERS, first)) o.name = first;
  }
  return out.filter((o) => o.name !== "[[" && o.name !== "((");
}

/** ラッパーの対象（`sudo rm` の rm）。oracle 側は、値を取るオプション・代入・時間を飛ばした最初の引数 */
function wrapperTargets(p: ParsedCommand, o: Oracle): { expected: string[]; ours: string[] } {
  const expected: string[] = [];
  for (const c of o.calls) {
    if (!c.literal || !Object.hasOwn(WRAPPERS, c.name)) continue;
    const spec = WRAPPERS[c.name];
    let skip = spec.skip ?? 0;
    for (let i = 0; i < c.args.length; i++) {
      const a = c.args[i];
      if (c.name === "command" && /^-[vV]+$/.test(a)) break;
      if (a.startsWith("-") && a.length > 1) {
        if (spec.values.includes(a)) i++;
      } else if (/^[A-Za-z_]\w*=/.test(a)) continue;
      else if (skip > 0) skip--;
      else {
        if (!a.startsWith("$")) expected.push(baseName(a));
        break;
      }
    }
  }
  const ours = p.commands.flatMap((c) => {
    const chain = c.name.split(" ");
    return chain.length > 1 && Object.hasOwn(WRAPPERS, chain[0]) ? [chain[1]] : [];
  });
  return { expected, ours };
}

// ---- 比較 ----
interface Diff {
  sequence: boolean;
  multiset: boolean;
  ours: string[];
  oracle: string[];
  missed: string[];
  spurious: string[];
  inlineExtra: string[];
  /** 緩い数え方（ヒアドキュメント由来の余分も許す）でのソース順一致 */
  lenientSequence: boolean;
  dynamic: string[];
}

/** LCS で対応づけ、対応の無い excused 由来のものを返す（main 由来の対応を優先） */
function unmatched(ours: Ours[], oracle: string[], excused: Ours["origin"][]): Set<number> {
  const n = ours.length;
  const m = oracle.length;
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  const w = (i: number) => (ours[i].origin === "main" ? 1001 : 1000);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1], ours[i].name === oracle[j] ? dp[i + 1][j + 1] + w(i) : 0);
    }
  }
  const matched = new Set<number>();
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (ours[i].name === oracle[j] && dp[i][j] === dp[i + 1][j + 1] + w(i)) {
      matched.add(i);
      i++;
      j++;
    } else if (dp[i][j] === dp[i + 1][j]) i++;
    else j++;
  }
  return new Set(ours.map((_, i) => i).filter((i) => !matched.has(i) && excused.includes(ours[i].origin)));
}

function subtract(a: string[], b: string[]): string[] {
  const rest = [...b];
  return a.filter((x) => {
    const i = rest.indexOf(x);
    if (i < 0) return true;
    rest.splice(i, 1);
    return false;
  });
}

function compare(parsed: ParsedCommand, o: Oracle): Diff {
  let mine = ourNames(parsed);
  const oracle = o.calls.filter((c) => c.literal).map((c) => c.name);
  const dynamic: string[] = [];
  for (const c of o.calls.filter((x) => !x.literal)) {
    const i = mine.findIndex((x) => x.name === c.name);
    if (i >= 0) dynamic.push(...mine.splice(i, 1).map((x) => x.name));
  }
  const drop = unmatched(mine, oracle, ["inline"]);
  const lenientDrop = unmatched(mine, oracle, ["inline", "heredoc"]);
  const inlineExtra = mine.filter((_, i) => drop.has(i)).map((x) => x.name);
  const ours = mine.filter((_, i) => !drop.has(i)).map((x) => x.name);
  const missed = subtract(oracle, ours);
  const spurious = subtract(ours, oracle);
  return {
    sequence: ours.join("\0") === oracle.join("\0"),
    multiset: missed.length === 0 && spurious.length === 0,
    ours,
    oracle,
    missed,
    spurious,
    inlineExtra,
    lenientSequence: mine.filter((_, i) => !lenientDrop.has(i)).map((x) => x.name).join("\0") === oracle.join("\0"),
    dynamic,
  };
}

/** 食い違う文のうち、中に食い違う文を持たない最小のもの */
function minimalFailures(src: string, o: Oracle): { text: string; diff: Diff }[] {
  const failing: { start: number; end: number; text: string; diff: Diff }[] = [];
  for (const s of o.stmts) {
    const sub = runOracle(s.text);
    if (!sub.ok) continue;
    const diff = compare(parseShellCommand(s.text), sub);
    if (!diff.sequence) failing.push({ ...s, diff });
  }
  const minimal = failing.filter(
    (a) => !failing.some((b) => b !== a && b.start >= a.start && b.end <= a.end && b.end - b.start < a.end - a.start),
  );
  return minimal.length ? minimal : [{ text: src, diff: compare(parseShellCommand(src), o) }];
}

/** 原因の推定（最小の食い違い片に対する見出し。上から順に最初に当たったもの） */
function cause(text: string, d: Diff): string {
  const miss = d.missed.length > 0;
  const heredoc = /<<-?\s*\\?['"]?[A-Za-z_]/.test(text);
  const rules: [string, boolean][] = [
    ["unquoted heredoc body: '<(' or '>(' (e.g. JS '=>(') read as process substitution", heredoc && d.spurious.length > 0 && /[<>]\(/.test(text)],
    ["function header glued to brace 'name(){' (header read as command, first body command lost)", /[\w.:-]+\(\)\{/.test(text)],
    ["case statement (pattern read as command / body command lost)", /(^|[\s;(])case\s[\s\S]*\sin[\s;]/.test(text)],
    ["[[ ]] test with operators/parens inside", /\[\[[\s\S]*(&&|\|\||\(|<|>)[\s\S]*\]\]/.test(text)],
    ["(( )) arithmetic command / C-style for", /(^|[\s;&|])(\(\(|for\s*\(\()/.test(text)],
    ["array assignment x=( )", /[A-Za-z_]\w*(\[[^\]]*\])?\+?=\(/.test(text)],
    ["heredoc", /<<-?\s*\\?['"]?[A-Za-z_]/.test(text)],
    ["comment containing quote/paren inside $( ) or multi-line block", /(^|\s)#[^\n]*['"`()]/.test(text)],
    ["$( ) containing case / unmatched paren", /\$\([\s\S]*\bcase\b/.test(text)],
    ["multi-line quoted string", /(['"])[^'"]*\n[^'"]*\1/.test(text)],
    ["function definition / body", /(^|\s)(function\s+\S+|[\w:.-]+\s*\(\s*\))\s*[{(]/.test(text)],
    ["line continuation", /\\\n/.test(text)],
    ["backslash-escaped quote or paren", /\\['"`()]/.test(text)],
    ["redirect before command", /^\s*\d*[<>]/.test(text)],
    ["redirect on group / compound command", /(\}|\)|\bdone|\bfi|\besac)\s*\d*[<>]/.test(text)],
    ["assignment prefix", miss && /(^|[;&|]\s*)[A-Za-z_]\w*=\S*\s+\S/.test(text)],
    ["keyword handling (for/select/in/!/time/coproc)", /(^|[\s;])(for|select|coproc|time|!)\s/.test(text)],
    ["command substitution / backticks", /\$\(|`/.test(text)],
    ["quoting", /['"]/.test(text)],
  ];
  return rules.find((r) => r[1])?.[0] ?? "other";
}

// ---- 実行 ----
const commands: string[] = readFileSync(corpusPath, "utf8")
  .split("\n")
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l).command as string);

const bump = (m: Map<string, number>, k: string, n = 1) => void m.set(k, (m.get(k) ?? 0) + n);
const sorted = (m: Map<string, number>, limit = Infinity) =>
  [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit);

for (const c of commands.slice(0, 200)) parseShellCommand(c); // ウォームアップ

const times: number[] = [];
let throws = 0;
let fallbacks = 0;
let lost = 0;
const badTokens = { parts: 0, slice: 0 };
let oracleFailures = 0;
let compared = 0;
let seqEqual = 0;
let lenientEqual = 0;
let setEqual = 0;
let strictEqual = 0;
let oracleNameTotal = 0;
const missed = new Map<string, number>();
const spurious = new Map<string, number>();
const inlineExtra = new Map<string, number>();
const dynamicNames = new Map<string, number>();
const chipRisk: Record<Risk, number> = { danger: 0, caution: 0, neutral: 0, readonly: 0 };
const cmdRisk: Record<Risk, number> = { danger: 0, caution: 0, neutral: 0, readonly: 0 };
const neutralNames = new Map<string, number>();
const readonlyRules = new Map<string, { count: number; example: string }>();
const flagged = new Map<string, { count: number; examples: string[] }>();
let wrapperExpected = 0;
let wrapperMatched = 0;
const wrapperMisses: string[] = [];
let shown = 0;
let funcDecls = 0;
const mismatches: { command: string; ours: string[]; oracle: string[] }[] = [];
const causes = new Map<string, { commands: number; examples: { snippet: string; ours: string[]; oracle: string[] }[] }>();
const failureSamples: string[] = [];

for (const command of commands) {
  let parsed: ParsedCommand;
  const t0 = performance.now();
  try {
    parsed = parseShellCommand(command);
  } catch {
    throws++;
    continue;
  }
  times.push(performance.now() - t0);
  // 例外を内部で握った場合の形（1 トークンで atoms なし）
  if (parsed.segments.length === 1 && parsed.atoms.length === 0) fallbacks++;
  if (losesCharacters(command, parsed)) lost++;
  for (const v of tokenViolations(command, parsed)) badTokens[v]++;

  cmdRisk[parsed.risk]++;
  for (const c of parsed.commands) {
    chipRisk[c.risk]++;
    const rule = mask(c.rule ?? c.name);
    if (c.risk === "neutral") bump(neutralNames, rule);
    if (c.risk === "readonly") {
      const e = readonlyRules.get(rule) ?? { count: 0, example: clip(c.src ?? c.name, 100).replace(/\n/g, "⏎") };
      e.count++;
      readonlyRules.set(rule, e);
    } else if (c.risk !== "neutral") {
      const key = `${c.risk} ${c.reason ?? "(no reason)"}`;
      const e = flagged.get(key) ?? { count: 0, examples: [] };
      e.count++;
      const ex = `${rule}: ${clip(c.src ?? c.name, 100).replace(/\n/g, "⏎")}`;
      if (e.examples.length < 2 && !e.examples.some((x) => x.startsWith(`${rule}:`))) e.examples.push(ex);
      flagged.set(key, e);
    }
  }
  // client/PermissionPreview.tsx の shouldShow と同じ条件
  if (parsed.segments.length >= 2 || command.length > 80 || parsed.risk === "danger" || parsed.risk === "caution") shown++;

  const oracle = runOracle(command);
  if (!oracle.ok) {
    oracleFailures++;
    if (failureSamples.length < 5) failureSamples.push(clip(command, 200));
    continue;
  }
  compared++;
  funcDecls += oracle.funcs.length;

  const w = wrapperTargets(parsed, oracle);
  wrapperExpected += w.expected.length;
  const missing = subtract(w.expected, w.ours);
  wrapperMatched += w.expected.length - missing.length;
  if (missing.length && wrapperMisses.length < 10) wrapperMisses.push(`${mask(missing.join(" "))}: ${clip(command, 150)}`);

  const d = compare(parsed, oracle);
  oracleNameTotal += d.oracle.length;
  // 正規化なし（チップ名そのまま vs CallExpr の名前そのまま）
  const raw = oracle.calls.filter((c) => c.literal && !c.decl).map((c) => c.name);
  if (parsed.commands.map((c) => c.name).join("\0") === raw.join("\0")) strictEqual++;
  if (d.sequence) seqEqual++;
  if (d.lenientSequence) lenientEqual++;
  if (d.multiset) setEqual++;
  for (const n of d.missed) bump(missed, mask(n));
  for (const n of d.spurious) bump(spurious, mask(n));
  for (const n of d.inlineExtra) bump(inlineExtra, mask(n));
  for (const n of d.dynamic) bump(dynamicNames, mask(n));
  if (!d.sequence) {
    const seen = new Set<string>();
    for (const f of minimalFailures(command, oracle)) {
      const key = cause(f.text, f.diff);
      const e = causes.get(key) ?? { commands: 0, examples: [] };
      causes.set(key, e);
      if (!seen.has(key)) e.commands++;
      seen.add(key);
      const ex = { snippet: clip(f.text, 400), ours: f.diff.ours.map(mask), oracle: f.diff.oracle.map(mask) };
      if (!e.examples.some((x) => x.snippet === ex.snippet)) e.examples.push(ex);
    }
    mismatches.push({ command: clip(command, 400), ours: d.ours.map(mask), oracle: d.oracle.map(mask) });
  }
}

times.sort((a, b) => a - b);
const quantile = (q: number) => times[Math.min(times.length - 1, Math.ceil(q * times.length) - 1)] ?? 0;
const pct = (a: number, b: number) => `${b ? ((100 * a) / b).toFixed(1) : "0.0"}% (${a}/${b})`;
const total = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

const causeList = [...causes]
  .map(([name, v]) => ({
    cause: name,
    commands: v.commands,
    examples: [...v.examples].sort((a, b) => a.snippet.length - b.snippet.length).slice(0, 3),
  }))
  .sort((a, b) => b.commands - a.commands);

const report = {
  normalization: NORMALIZATION,
  corpus: commands.length,
  oracleParseFailures: oracleFailures,
  oracleFailureSamples: failureSamples,
  parserThrows: throws,
  parserFallbacks: fallbacks,
  invariantViolations: { lostCharacters: lost, partsMismatch: badTokens.parts, sliceMismatch: badTokens.slice },
  agreement: {
    compared,
    sequenceEqual: seqEqual,
    lenientSequenceEqual: lenientEqual,
    multisetEqual: setEqual,
    strictSequenceEqualWithoutNormalization: strictEqual,
    oracleNames: oracleNameTotal,
    functionDeclarations: funcDecls,
    missed: sorted(missed),
    spurious: sorted(spurious),
    inlineExtra: sorted(inlineExtra),
    dynamic: sorted(dynamicNames),
  },
  chipRisk,
  commandRisk: cmdRisk,
  neutralTop: sorted(neutralNames),
  wrapperTargets: { expected: wrapperExpected, matched: wrapperMatched, misses: wrapperMisses },
  readonlyRules: [...readonlyRules].sort((a, b) => b[1].count - a[1].count),
  flagged: [...flagged].sort((a, b) => b[1].count - a[1].count),
  card: { shown, hidden: commands.length - shown },
  parseMs: { median: quantile(0.5), p95: quantile(0.95), max: times.at(-1) ?? 0 },
  causes: causeList,
  mismatches: mismatches.slice(0, 40),
  mismatchCount: mismatches.length,
};

const list = (rows: [string, number][]) => rows.map(([n, c]) => `${n.length > 60 ? `${n.slice(0, 60)}…` : n}×${c}`).join(", ") || "(none)";
const chips = Object.values(chipRisk).reduce((a, b) => a + b, 0);
const risks: Risk[] = ["danger", "caution", "neutral", "readonly"];
const lines = [
  "== permission-preview corpus eval ==",
  "normalization:",
  ...NORMALIZATION.map((n) => `  - ${n}`),
  "",
  `corpus: ${commands.length} unique commands`,
  `oracle parse failures (excluded from agreement): ${oracleFailures}`,
  `parser throws: ${throws} / internal fallbacks: ${fallbacks}`,
  `invariant violations: lost characters=${lost}, parts mismatch=${badTokens.parts}, slice mismatch=${badTokens.slice}`,
  "",
  `sequence equal: ${pct(seqEqual, compared)}`,
  `multiset equal: ${pct(setEqual, compared)}`,
  `sequence equal, lenient (heredoc extras excused too): ${pct(lenientEqual, compared)}`,
  `sequence equal without normalization: ${pct(strictEqual, compared)}`,
  `oracle names total: ${oracleNameTotal} (function declarations, not counted: ${funcDecls})`,
  `missed: ${total(missed)} — ${list(sorted(missed, 40))}`,
  `spurious: ${total(spurious)} — ${list(sorted(spurious, 40))}`,
  `inline extra (-c/eval, not spurious): ${total(inlineExtra)} — ${list(sorted(inlineExtra, 20))}`,
  `dynamic command words (not scored): ${total(dynamicNames)} — ${list(sorted(dynamicNames, 20))}`,
  "",
  `chip risk (${chips}): ${risks.map((r) => `${r}=${pct(chipRisk[r], chips)}`).join(", ")}`,
  `command risk: ${risks.map((r) => `${r}=${pct(cmdRisk[r], commands.length)}`).join(", ")}`,
  `neutral rules: ${list(report.neutralTop)}`,
  `wrapper targets: ${pct(wrapperMatched, wrapperExpected)}`,
  ...wrapperMisses.map((m) => `  miss ${m.replace(/\n/g, "⏎")}`),
  "",
  "== readonly rules that fired (rule ×count — example) ==",
  ...report.readonlyRules.map(([k, v]) => `  ${k} ×${v.count} — ${v.example}`),
  "",
  "== danger / caution by reason ==",
  ...report.flagged.flatMap(([k, v]) => [`  ${k} ×${v.count}`, ...v.examples.map((e) => `      ${e}`)]),
  "",
  `card shown: ${pct(shown, commands.length)} / hidden: ${commands.length - shown}`,
  `parse time ms: median=${report.parseMs.median.toFixed(3)} p95=${report.parseMs.p95.toFixed(3)} max=${report.parseMs.max.toFixed(3)}`,
  "",
  `== mismatches: ${mismatches.length} commands, by apparent cause (a command can have several) ==`,
  ...causeList.flatMap((c) => [
    "",
    `[${c.commands}] ${c.cause}`,
    ...c.examples.flatMap((e) => [
      `  | ${e.snippet.replace(/\n/g, "\n  | ")}`,
      `    ours:   ${e.ours.join(" ")}`,
      `    oracle: ${e.oracle.join(" ")}`,
    ]),
  ]),
];
console.log(lines.join("\n"));
if (outDir) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2), { mode: 0o600 });
}
