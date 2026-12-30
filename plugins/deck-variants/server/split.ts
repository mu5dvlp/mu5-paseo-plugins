// ファイル全体の左右比較の行を作る。左右それぞれの行を順に並べると、そのファイルと一致する。
import type { SideLine, SplitRow } from "../shared/variants.ts";
import { SequenceMatcher } from "./difflib.ts";
import { intraline, toRef, type Side } from "./diff.ts";
import { pairSlides, parseSlides, splitLines, type Slide } from "./slides.ts";

export type SplitSide = Side & {
  /** 実ファイルにある variant-of 行。変更とは数えない。 */
  markerText?: string;
};

type LineRow = Extract<SplitRow, { kind: "line" }>;

export function buildSplit(from: SplitSide, to: SplitSide): SplitRow[] {
  const a = parseSlides(from.content);
  const b = parseSlides(to.content);
  const left = splitLines(from.content);
  const right = splitLines(to.content);
  const number = (side: SplitSide, i: number) => i + (side.markerLine !== null && i >= side.markerLine ? 2 : 1);
  // スライドの範囲は次のスライドの開始まで。区切りや空行も漏れなく含む。
  const range = (slides: Slide[], lines: string[], i: number): [number, number] => [
    slides[i].start,
    i + 1 < slides.length ? slides[i + 1].start : lines.length,
  ];
  const rows: SplitRow[] = [];

  for (const pair of pairSlides(a, b)) {
    const old = pair.kind === "added" ? null : pair.old;
    const next = pair.kind === "removed" ? null : pair.new;
    const [i1, i2] = old === null ? [0, 0] : range(a, left, old);
    const [j1, j2] = next === null ? [0, 0] : range(b, right, next);
    if (i1 === i2 && j1 === j2) continue;
    rows.push({
      kind: "slide",
      change: pair.kind,
      ...(old === null ? {} : { old: toRef(a[old], from.markerLine) }),
      ...(next === null ? {} : { new: toRef(b[next], to.markerLine) }),
    });
    const x = left.slice(i1, i2);
    const y = right.slice(j1, j2);
    for (const [tag, p1, p2, q1, q2] of new SequenceMatcher(x, y).getOpcodes()) {
      for (let k = 0; k < Math.max(p2 - p1, q2 - q1); k++) {
        const l: SideLine | undefined = p1 + k < p2 ? { n: number(from, i1 + p1 + k), text: x[p1 + k] } : undefined;
        const r: SideLine | undefined = q1 + k < q2 ? { n: number(to, j1 + q1 + k), text: y[q1 + k] } : undefined;
        if (tag === "equal") {
          // 同じ本文は右側だけで送る
          delete l!.text;
        } else if (l && r) {
          const segments = intraline(l.text!, r.text!);
          if (segments) [l.segments, r.segments] = segments;
        }
        rows.push({
          kind: "line",
          change: tag === "equal" ? "equal" : "changed",
          ...(l ? { left: l } : {}),
          ...(r ? { right: r } : {}),
        });
      }
    }
  }

  const insertMarker = (key: "left" | "right", side: SplitSide) => {
    if (side.markerLine === null || side.markerText === undefined) return;
    const after = side.markerLine + 2;
    let at = rows.findIndex((row) => row.kind === "line" && row[key]?.n === after);
    if (at < 0) at = rows.length;
    const line = { n: side.markerLine + 1, text: side.markerText };
    const previous = rows[at - 1];
    if (previous?.kind === "line" && previous.change === "marker" && !previous[key]) previous[key] = line;
    else rows.splice(at, 0, { kind: "line", change: "marker", [key]: line } as LineRow);
  };
  insertMarker("right", to);
  insertMarker("left", from);
  return rows;
}
