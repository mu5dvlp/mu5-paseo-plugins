// MOCK: 本物のパーサの結果に、まだ出ないかもしれない情報を後から足す（mock: true のサンプルだけ）。
// パーサが同じ情報を出すようになれば、ここは何も変えない。
import { parseShellCommand as parse } from "../../client/shell.ts";
import { SAMPLES } from "./samples.mjs";

const MOCKED = new Set(SAMPLES.filter((s) => s.mock).flatMap((s) => s.commands));
const REASONS = { rm: "削除", pkill: "プロセス終了", git: "強制 push", npm: "パッケージ操作", curl: "通信" };

// パーサが各フィールドをもう出すかを、固定の入力で一度だけ調べる。出すフィールドは mock しない。
const items = (command) => parse(command).segments.flatMap((s) => s.tokens.flatMap((t) => [t, ...(t.parts ?? [])]));
const loop = parse("for a in b; do c; done").segments;
const REAL = {
  reason: items("rm x").some((t) => t.reason),
  redirectRisk: items("echo a > b").some((t) => t.kind === "redirect" && t.risk),
  depth: loop.some((s) => s.depth > 0),
  moveDo: !loop.some((s) => s.tokens.length > 1 && s.tokens[0].text === "do"),
  scriptParts: items("bash <<'EOF'\nrm x\nEOF").some((t) => t.kind === "heredoc" && t.parts),
};
/** 何か 1 つでも足しているか。全部パーサが出すなら見出しに (mock) を付けない。 */
export const MOCKING = !Object.values(REAL).every(Boolean);

function addFields(item) {
  // /dev/null や 2>&1 はファイルへの書き込みではない
  const writes = item.kind === "redirect" && item.text.includes(">") && !/\/dev\/null|>&\d/.test(item.text);
  if (!REAL.redirectRisk && writes) item.risk ??= "caution";
  if (REAL.reason) return;
  if (writes) item.reason ??= "ファイルへ書き込み";
  if (item.kind === "command" && (item.risk === "danger" || item.risk === "caution")) item.reason ??= REASONS[item.text];
}

/** シェルに渡すヒアドキュメントの本文を、行頭の語をコマンドにした parts にする。 */
function scriptParts(text) {
  return text.split(/(?<=\n)/).flatMap((line) => {
    const m = /^(\s*)(\S+)([\s\S]*)$/.exec(line);
    if (!m || /^EOF\s*$/.test(line)) return [{ kind: "heredoc", text: line }];
    const risk = m[2] === "rm" ? "danger" : "readonly";
    return [
      { kind: "heredoc", text: m[1] },
      { kind: "command", text: m[2], risk, reason: !REAL.reason && risk === "danger" ? REASONS.rm : undefined },
      { kind: "heredoc", text: m[3] },
    ];
  });
}

export function parseShellCommand(command) {
  const parsed = parse(command);
  if (!MOCKED.has(command)) return parsed;
  const { segments } = parsed;

  for (const segment of segments) {
    for (const token of segment.tokens) {
      addFields(token);
      token.parts?.forEach(addFields);
      if (!REAL.scriptParts && token.kind === "heredoc" && !token.parts && segment.commandName === "bash") {
        token.parts = scriptParts(token.text);
      }
    }
  }
  if (!REAL.reason) {
    for (const chip of parsed.commands) {
      if (chip.risk === "danger" || chip.risk === "caution") chip.reason ??= REASONS[chip.name];
    }
  }

  // 行頭の do / then を前の行の末尾へ移す
  if (!REAL.moveDo) {
    for (let i = 1; i < segments.length; i++) {
      const [first, ...others] = segments[i].tokens;
      if (others.length === 0 || (first.text !== "do" && first.text !== "then")) continue;
      segments[i - 1].tokens.push(first);
      segments[i].tokens = others;
      segments[i].commandTokens = segments[i].commandTokens.map((n) => n - 1);
    }
  }

  // ループ / if / case の本体を 1 段下げる
  if (!REAL.depth) {
    let level = 0;
    for (const segment of segments) {
      const words = segment.tokens.map((t) => t.text);
      if (["done", "fi", "esac", "else", "elif"].includes(words[0])) level = Math.max(0, level - 1);
      segment.depth += level;
      if (words.at(-1) === "do" || words.at(-1) === "then" || words[0] === "else" || words[0] === "case") level++;
    }
  }
  return parsed;
}
