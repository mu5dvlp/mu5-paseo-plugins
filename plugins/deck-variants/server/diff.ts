// 2 つの版の差分を、デッキ順のスライド単位のエントリに組み立てる。
import type { DiffEntry, DiffLine, Segment, SlideRef } from "../shared/variants.ts";
import { SequenceMatcher } from "./difflib.ts";
import { pairSlides, parseSlides, type Pair, type Slide } from "./slides.ts";

export type Side = {
  /** マーカー行を除いた本文。 */
  content: string;
  /** 実ファイルから除いたマーカー行の番号（0 始まり）。行番号の補正に使う。 */
  markerLine: number | null;
};

export function toRef(slide: Slide, markerLine: number | null): SlideRef {
  const index = slide.body ? slide.body[0] : slide.start;
  const shifted = markerLine !== null && index >= markerLine ? 1 : 0;
  return { page: slide.page, heading: slide.heading, line: index + 1 + shifted };
}

const MAX_INTRALINE = 2000;

export function intraline(a: string, b: string): [Segment[], Segment[]] | null {
  if (a.length > MAX_INTRALINE || b.length > MAX_INTRALINE) return null;
  const x = Array.from(a);
  const y = Array.from(b);
  const matcher = new SequenceMatcher(x, y);
  // ほぼ別の行を強調すると読みにくいので出さない
  if (matcher.ratio() < 0.3) return null;
  const left: Segment[] = [];
  const right: Segment[] = [];
  for (const [tag, i1, i2, j1, j2] of matcher.getOpcodes()) {
    const hl = tag !== "equal";
    if (i2 > i1) left.push({ text: x.slice(i1, i2).join(""), hl });
    if (j2 > j1) right.push({ text: y.slice(j1, j2).join(""), hl });
  }
  return [left, right];
}

export function lineDiff(a: string, b: string): DiffLine[] {
  const x = a ? a.split("\n") : [];
  const y = b ? b.split("\n") : [];
  const out: DiffLine[] = [];
  for (const [tag, i1, i2, j1, j2] of new SequenceMatcher(x, y).getOpcodes()) {
    if (tag === "equal") {
      for (const text of x.slice(i1, i2)) out.push({ type: "ctx", text });
      continue;
    }
    const dels: DiffLine[] = x.slice(i1, i2).map((text) => ({ type: "del", text }));
    const adds: DiffLine[] = y.slice(j1, j2).map((text) => ({ type: "add", text }));
    for (let k = 0; k < Math.min(dels.length, adds.length); k++) {
      const segments = intraline(dels[k].text, adds[k].text);
      if (segments) [dels[k].segments, adds[k].segments] = segments;
    }
    out.push(...dels, ...adds);
  }
  return out;
}

/** overrides 側がさわったスライド（旧版の添字）と、追加した位置。 */
function touchedBy(pairs: Pair[]) {
  const slides = new Set<number>();
  const inserts = new Set<number>();
  for (const p of pairs) {
    if (p.kind === "changed" || p.kind === "removed") slides.add(p.old);
    else if (p.kind === "added") inserts.add(p.at);
  }
  return { slides, inserts };
}

/** `override` を渡すと（pending 表示）、バリアント側もさわった箇所に印を付ける。 */
export function buildEntries(from: Side, to: Side, override?: string): DiffEntry[] {
  const a = parseSlides(from.content);
  const b = parseSlides(to.content);
  const touched = override === undefined ? null : touchedBy(pairSlides(a, parseSlides(override)));
  const entries: DiffEntry[] = [];
  for (const p of pairSlides(a, b)) {
    const old = p.kind === "added" ? undefined : toRef(a[p.old], from.markerLine);
    const next = p.kind === "removed" ? undefined : toRef(b[p.new], to.markerLine);
    if (p.kind === "equal") {
      const last = entries[entries.length - 1];
      if (last?.kind === "equal-run") last.count++;
      else entries.push({ kind: "equal-run", old, new: next, count: 1, hunks: [] });
      continue;
    }
    const conflict = touched && (p.kind === "added" ? touched.inserts.has(p.at) : touched.slides.has(p.old));
    entries.push({
      kind: p.kind,
      old,
      new: next,
      count: 1,
      hunks: lineDiff(p.kind === "added" ? "" : a[p.old].text, p.kind === "removed" ? "" : b[p.new].text),
      ...(conflict ? { conflict: "possible" as const } : {}),
    });
  }
  return entries;
}

export function countEntries(entries: DiffEntry[]) {
  const counts = { changed: 0, added: 0, removed: 0 };
  for (const e of entries) if (e.kind !== "equal-run") counts[e.kind]++;
  return counts;
}

/** variant.py status の行と同じ形式（parity 確認とテスト用）。 */
export function entryLabels(entries: DiffEntry[]): string[] {
  const counts = new Map<string, number>();
  for (const e of entries) {
    if (e.kind === "equal-run") continue;
    const slide = (e.new ?? e.old)!;
    const heading = slide.heading || "(見出しなし)";
    const label =
      e.kind === "removed"
        ? `削除: 「${heading}」`
        : `${e.kind === "added" ? "追加" : "変更"}: ${slide.page === 0 ? "front-matter" : `p.${slide.page}「${heading}」`}`;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts].map(([label, n]) => (n > 1 ? `${label} ×${n}` : label));
}
