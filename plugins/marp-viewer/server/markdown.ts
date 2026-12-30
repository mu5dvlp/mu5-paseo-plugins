// デッキの Markdown を読むための純粋な関数 (SDK にも marp にも依存しない)

export function frontMatter(source: string): { body: string; lines: number } | null {
  const lines = source.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0]?.trimEnd() !== "---") return null;
  for (let i = 1; i < lines.length; i++) {
    if (/^(---|\.\.\.)\s*$/.test(lines[i]!)) return { body: lines.slice(1, i).join("\n"), lines: i + 1 };
  }
  return null;
}

export function isMarpDeck(source: string): boolean {
  const fm = frontMatter(source);
  return !!fm && /^marp:[ \t]*true[ \t]*(#.*)?$/m.test(fm.body);
}

export function plainText(inline: string): string {
  return inline
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function firstHeading(source: string): string {
  const fm = frontMatter(source);
  let fence = false;
  for (const line of source.split(/\r?\n/).slice(fm?.lines ?? 0)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    const m = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (m) {
      const text = plainText(m[1]!);
      if (text) return text;
    }
  }
  return "";
}

/**
 * スライド開始トークンの行 (0 始まり。区切りの `---` を指す) から、
 * そのスライドの最初の中身の行 (1 始まり) を求める。
 */
export function contentLine(lines: readonly string[], start: number, frontMatterLines: number): number {
  let i = Math.max(start, 0);
  if (i < frontMatterLines) i = frontMatterLines;
  while (i < lines.length && (lines[i]!.trim() === "" || /^ {0,3}([-*_])( *\1){2,} *$/.test(lines[i]!))) i++;
  return Math.min(i, Math.max(lines.length - 1, 0)) + 1;
}

/** JSONC (コメントと末尾カンマ) を読む。文字列の中身は変えない。 */
export function parseJsonc(text: string): unknown {
  const string = /"(?:\\.|[^"\\])*"/.source;
  const noComments = text
    .replace(/^\uFEFF/, "")
    .replace(new RegExp(`(${string})|//[^\\n]*|/\\*[\\s\\S]*?\\*/`, "g"), (_, s: string | undefined) => s ?? " ");
  const noCommas = noComments.replace(new RegExp(`(${string})|,(?=\\s*[}\\]])`, "g"), (_, s: string | undefined) => s ?? "");
  return JSON.parse(noCommas);
}

/** `markdown.marp.themes` のうちローカルのパスだけ */
export function settingsThemes(json: unknown): string[] {
  const value = (json as Record<string, unknown> | null)?.["markdown.marp.themes"];
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string" && v !== "" && !/^[a-z][a-z0-9+.-]+:/i.test(v));
}
