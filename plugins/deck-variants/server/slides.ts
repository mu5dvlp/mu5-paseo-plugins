// scripts/variant.py の読み取り側（split_marker / SlideMap / describe_changes）の移植。
// Python の文字列処理（splitlines / strip / \s）と結果がずれないようにしている。
import { ratioFrom, SequenceMatcher } from "./difflib.ts";

const WS = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const STRIP_RE = new RegExp(`^[${WS}]+|[${WS}]+$`, "g");
const SPACES_RE = new RegExp(`[${WS}]+`, "g");
const HEADING_RE = new RegExp(`^#{1,6}[${WS}]+([^\\n]*)$`);
const LINE_END_RE = /\r\n|[\n\v\f\r\x1c-\x1e\x85\u2028\u2029]/g;
const MARKER_RE = /^variant-of:[ \t]*([^\t\n\v\f\r ]+)@([0-9a-f]{40})[ \t]*(#.*)?\r?\n?$/;

export const pyStrip = (s: string) => s.replace(STRIP_RE, "");

export function splitLines(text: string, keepEnds = false): string[] {
  const out: string[] = [];
  let start = 0;
  for (const m of text.matchAll(LINE_END_RE)) {
    const end = m.index + m[0].length;
    out.push(text.slice(start, keepEnds ? end : m.index));
    start = end;
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}

function frontMatterEnd(lines: string[]): number | null {
  if (!lines.length || pyStrip(lines[0]) !== "---") return null;
  for (let i = 1; i < lines.length; i++) if (pyStrip(lines[i]) === "---") return i;
  return null;
}

export type Marker = { base: string; sha: string; line: number };

/** マーカー行を除いた本文と、マーカー（行番号は 0 始まり）。 */
export function splitMarker(text: string): { content: string; marker: Marker | null } {
  const lines = splitLines(text, true);
  const end = frontMatterEnd(lines);
  for (let i = 1; i < (end ?? 0); i++) {
    const m = MARKER_RE.exec(lines[i]);
    if (m) {
      lines.splice(i, 1);
      return { content: lines.join(""), marker: { base: m[1], sha: m[2], line: i } };
    }
  }
  return { content: text, marker: null };
}

function clean(s: string): string {
  return pyStrip(
    s
      .replace(new RegExp(`<br[${WS}]*/?>`, "g"), " ")
      .replace(/<[^>]+>/g, "")
      .replace(SPACES_RE, " "),
  );
}

export type Slide = {
  /** 0 は front-matter。 */
  page: number;
  /** 本文の最初と最後の非空行（0 始まり）。空のスライドは null。 */
  body: [number, number] | null;
  /** 空のスライドの位置に使う開始行。 */
  start: number;
  heading: string;
  text: string;
};

export function parseSlides(source: string): Slide[] {
  const lines = splitLines(source);
  const slides: Slide[] = [];
  const end = frontMatterEnd(lines);
  let start = 0;
  if (end !== null) {
    slides.push({ page: 0, body: [0, end], start: 0, heading: "", text: "" });
    start = end + 1;
  }
  let cur: Slide = { page: 1, body: null, start, heading: "", text: "" };
  let fence: string | null = null;
  let inComment = false;
  let fallback = "";
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    const s = pyStrip(line);
    let isSep = false;
    const m = /^(```+|~~~+)/.exec(s);
    if (m && !inComment) {
      if (fence === null) fence = m[1][0].repeat(3);
      else if (s.startsWith(fence)) fence = null;
    } else if (fence === null) {
      if (inComment) {
        inComment = !s.includes("-->");
      } else if (s.startsWith("<!--") && !s.includes("-->")) {
        inComment = true;
      } else if (s === "---") {
        isSep = true;
      } else {
        const h = HEADING_RE.exec(line);
        if (h && !cur.heading) cur.heading = clean(h[1]);
        else if (s && !s.startsWith("<!--") && !fallback) fallback = Array.from(clean(s)).slice(0, 24).join("");
      }
    }
    if (isSep) {
      cur.heading = cur.heading || fallback;
      slides.push(cur);
      cur = { page: cur.page + 1, body: null, start: i + 1, heading: "", text: "" };
      fallback = "";
    } else if (s) {
      cur.body = [cur.body ? cur.body[0] : i, i];
    }
  }
  cur.heading = cur.heading || fallback;
  slides.push(cur);
  for (const slide of slides) {
    if (slide.body) slide.text = lines.slice(slide.body[0], slide.body[1] + 1).join("\n");
  }
  return slides;
}

/** 2 枚の対応しやすさ。0 は組にしない。見出しが同じことを、本文がどれだけ似ているかより優先する。 */
function likeness(a: Slide, b: Slide): number {
  if (a.page === 0 || b.page === 0) return a.page === b.page ? 3 : 0;
  // `_class` などの指定は無関係なスライドにも共通するので比べない
  const [x, y] = [a, b].map((s) => Array.from(s.text.replace(/<!--[ \t]*_?[A-Za-z]+:[^\n]*?-->/g, "").trim()));
  if (a.heading !== "" && a.heading === b.heading) return 1 + new SequenceMatcher(x, y).ratio();
  const ratio = ratioFrom(x, y, 0.5);
  // 表紙同士は、どちらを書き直していても組にする
  return a.page === 1 && b.page === 1 ? Math.max(ratio, 0.5) : ratio;
}

/** 添字は parseSlides の配列のもの。 */
export type Pair =
  | { kind: "equal"; old: number; new: number }
  | { kind: "changed"; old: number; new: number }
  | { kind: "added"; new: number; at: number }
  | { kind: "removed"; old: number };

/** 順序を保ったまま、対応しやすさの合計が最大になる組み合わせを選ぶ。variant.py の pair_slides() と同じ。 */
function pairChanged(a: Slide[], b: Slide[], [i1, i2, j1, j2]: [number, number, number, number]): Pair[] {
  const score = a.slice(i1, i2).map((old) => b.slice(j1, j2).map((next) => likeness(old, next)));
  const rows = i2 - i1;
  const columns = j2 - j1;
  const best = Array.from({ length: rows + 1 }, () => new Array<number>(columns + 1).fill(0));
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      const pair = score[i][j] ? score[i][j] + best[i + 1][j + 1] : 0;
      best[i][j] = Math.max(pair, best[i + 1][j], best[i][j + 1]);
    }
  }
  const out: Pair[] = [];
  let removed: Pair[] = [];
  let consumed = i1;
  let i = 0;
  let j = 0;
  while (i < rows && j < columns) {
    if (score[i][j] && score[i][j] + best[i + 1][j + 1] === best[i][j]) {
      out.push(...removed, { kind: "changed", old: i1 + i++, new: j1 + j++ });
      removed = [];
      consumed = i1 + i;
    } else if (best[i + 1][j] === best[i][j]) removed.push({ kind: "removed", old: i1 + i++ });
    else out.push({ kind: "added", new: j1 + j++, at: consumed });
  }
  while (j < columns) out.push({ kind: "added", new: j1 + j++, at: consumed });
  out.push(...removed);
  while (i < rows) out.push({ kind: "removed", old: i1 + i++ });
  return out;
}

/** variant.py の describe_changes() と同じ順序の対応付け。`at` は挿入位置（直前までに消費した旧スライド数）。 */
export function pairSlides(a: Slide[], b: Slide[]): Pair[] {
  const out: Pair[] = [];
  const matcher = new SequenceMatcher(
    a.map((s) => s.text),
    b.map((s) => s.text),
  );
  for (const [tag, i1, i2, j1, j2] of matcher.getOpcodes()) {
    if (tag === "equal") for (let k = 0; k < i2 - i1; k++) out.push({ kind: "equal", old: i1 + k, new: j1 + k });
    else out.push(...pairChanged(a, b, [i1, i2, j1, j2]));
  }
  return out;
}
