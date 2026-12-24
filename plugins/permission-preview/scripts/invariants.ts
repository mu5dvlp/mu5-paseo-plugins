// parseShellCommand が守るべき 2 つの不変条件（プラグインの CLAUDE.md）。テストと eval-corpus.ts が使う。
import type { ParsedCommand } from "../client/shell.ts";

/** 不変条件 1: 区切りと全トークンを連結すると、空白以外の文字がすべて残る */
export function losesCharacters(cmd: string, p: ParsedCommand): boolean {
  const rebuilt =
    p.segments.map((s) => s.separator + s.tokens.map((t) => t.text).join("")).join("") + p.trailingSeparator;
  // ヒアドキュメントの本体は元の行の後ろに来るため、順序ではなく文字の多重集合で比べる
  const norm = (t: string) => [...t.replace(/\s+/g, "")].sort().join("");
  return norm(rebuilt) !== norm(cmd);
}

/** 不変条件 2: parts の連結はトークンの text に一致し、text は元の文字列のスライス */
export function tokenViolations(cmd: string, p: ParsedCommand): ("parts" | "slice")[] {
  const out: ("parts" | "slice")[] = [];
  for (const seg of p.segments) {
    for (const t of seg.tokens) {
      if (t.parts && t.parts.map((x) => x.text).join("") !== t.text) out.push("parts");
      if (cmd.slice(t.start, t.end) !== t.text) out.push("slice");
    }
  }
  return out;
}
