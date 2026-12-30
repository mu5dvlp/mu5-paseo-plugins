// 左右比較の行を、一覧に並べる要素にする。折りたたみ・上下表示・変更箇所の位置・コピーする本文。
import type { Segment, SplitRow } from "../shared/variants";

export type LineRow = Extract<SplitRow, { kind: "line" }>;
export type SlideRow = Extract<SplitRow, { kind: "slide" }>;

export type UnifiedLine = {
  sign: "ctx" | "del" | "add" | "marker";
  old?: number;
  new?: number;
  text: string;
  segments?: Segment[];
};

/** 変更のかたまりのうち、この行のコピーボタンでコピーする本文。 */
export type BlockCopy = { left?: string; right?: string };

export type Item =
  | { type: "slide"; key: string; row: SlideRow }
  | { type: "gap"; key: string; id: number; count: number }
  | { type: "split"; key: string; row: LineRow; copy?: BlockCopy }
  | { type: "unified"; key: string; line: UnifiedLine; copy?: string };

const CONTEXT = 3;

/** 変更の前後だけを残したときに隠す行。キーは隠す範囲の先頭の添字。 */
function hiddenRuns(rows: SplitRow[]): Map<number, number[]> {
  const lines = rows.flatMap((row, i) => (row.kind === "line" ? [i] : []));
  const keep = new Array<boolean>(lines.length).fill(false);
  lines.forEach((index, at) => {
    if ((rows[index] as LineRow).change !== "changed") return;
    for (let k = Math.max(0, at - CONTEXT); k <= Math.min(lines.length - 1, at + CONTEXT); k++) keep[k] = true;
  });
  const runs = new Map<number, number[]>();
  let run: number[] = [];
  const close = () => {
    // 1 行だけなら隠さない
    if (run.length > 1) runs.set(run[0], run);
    run = [];
  };
  lines.forEach((index, at) => (keep[at] ? close() : run.push(index)));
  close();
  return runs;
}

/**
 * 変更の行が続く範囲（かたまり）ごとに、片側の行だけをつなげた本文を作る。
 * キーはボタンを置く行の添字で、かたまりの中でその側の行が最初にある行。空白しかない側には置かない。
 */
function blockCopies(rows: SplitRow[]): Map<number, BlockCopy> {
  const copies = new Map<number, BlockCopy>();
  let block: number[] = [];
  const close = () => {
    for (const side of ["left", "right"] as const) {
      const at = block.filter((i) => (rows[i] as LineRow)[side]);
      const lines = at.map((i) => (rows[i] as LineRow)[side]!.text!.replace(/\r$/, ""));
      if (!lines.some((line) => line.trim())) continue;
      copies.set(at[0], { ...copies.get(at[0]), [side]: lines.join("\n").replace(/\n+$/, "") });
    }
    block = [];
  };
  rows.forEach((row, i) => (row.kind === "line" && row.change === "changed" ? block.push(i) : close()));
  close();
  return copies;
}

const single = (row: LineRow): UnifiedLine =>
  row.change === "marker"
    ? { sign: "marker", old: row.left?.n, new: row.right?.n, text: (row.right ?? row.left)!.text! }
    : { sign: "ctx", old: row.left?.n, new: row.right?.n, text: row.right!.text! };

export function buildItems(rows: SplitRow[], options: { expanded: ReadonlySet<number>; showAll: boolean; unified: boolean }): Item[] {
  const runs = options.showAll ? new Map<number, number[]>() : hiddenRuns(rows);
  const copies = blockCopies(rows);
  const items: Item[] = [];
  // 上下表示では、連続する変更の削除行をまとめてから追加行を出す
  let adds: Item[] = [];
  const flush = () => {
    items.push(...adds);
    adds = [];
  };
  for (let i = 0; i < rows.length; i++) {
    const run = runs.get(i);
    if (run && !options.expanded.has(i)) {
      flush();
      items.push({ type: "gap", key: `g${i}`, id: i, count: run.length });
      const end = run[run.length - 1];
      // 隠した範囲の最後の見出しは、続く行の所属がわかるように残す
      for (let k = end; k > i; k--) {
        if (rows[k].kind === "slide") {
          items.push({ type: "slide", key: `s${k}`, row: rows[k] as SlideRow });
          break;
        }
      }
      i = end;
      continue;
    }
    const row = rows[i];
    if (row.kind === "slide") {
      flush();
      items.push({ type: "slide", key: `s${i}`, row });
    } else if (!options.unified) {
      items.push({ type: "split", key: `l${i}`, row, copy: copies.get(i) });
    } else if (row.change !== "changed") {
      flush();
      items.push({ type: "unified", key: `l${i}`, line: single(row) });
    } else {
      const { left, right } = row;
      if (left) {
        const line: UnifiedLine = { sign: "del", old: left.n, text: left.text!, segments: left.segments };
        items.push({ type: "unified", key: `d${i}`, line, copy: copies.get(i)?.left });
      }
      if (right) {
        const line: UnifiedLine = { sign: "add", new: right.n, text: right.text!, segments: right.segments };
        adds.push({ type: "unified", key: `a${i}`, line, copy: copies.get(i)?.right });
      }
    }
  }
  flush();
  return items;
}

function isChange(item: Item): boolean | null {
  if (item.type === "split") return item.row.change === "changed";
  if (item.type === "unified") return item.line.sign === "add" || item.line.sign === "del";
  return item.type === "gap" ? false : null;
}

/** 変更のかたまりが始まる要素の添字。スライドの見出しはかたまりを区切らない。 */
export function changeStarts(items: Item[]): number[] {
  const starts: number[] = [];
  let inside = false;
  items.forEach((item, i) => {
    const change = isChange(item);
    if (change === null) return;
    if (change && !inside) {
      // 直前がスライドの見出しなら、そこから見せる
      starts.push(items[i - 1]?.type === "slide" ? i - 1 : i);
    }
    inside = change;
  });
  return starts;
}
