// Python の difflib.SequenceMatcher（isjunk=None, autojunk=False）の移植。
// variant.py status と同じ対応付けにするため、アルゴリズムを変えないこと。

export type Tag = "equal" | "replace" | "delete" | "insert";
export type Opcode = [tag: Tag, i1: number, i2: number, j1: number, j2: number];
export type Block = [i: number, j: number, size: number];

export class SequenceMatcher<T> {
  private b2j = new Map<T, number[]>();
  private blocks: Block[] | null = null;
  readonly a: readonly T[];
  readonly b: readonly T[];

  constructor(a: readonly T[], b: readonly T[]) {
    this.a = a;
    this.b = b;
    b.forEach((elt, j) => {
      const list = this.b2j.get(elt);
      if (list) list.push(j);
      else this.b2j.set(elt, [j]);
    });
  }

  private findLongestMatch(alo: number, ahi: number, blo: number, bhi: number): Block {
    let besti = alo;
    let bestj = blo;
    let bestsize = 0;
    let j2len = new Map<number, number>();
    for (let i = alo; i < ahi; i++) {
      const next = new Map<number, number>();
      for (const j of this.b2j.get(this.a[i]) ?? []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (j2len.get(j - 1) ?? 0) + 1;
        next.set(j, k);
        if (k > bestsize) {
          besti = i - k + 1;
          bestj = j - k + 1;
          bestsize = k;
        }
      }
      j2len = next;
    }
    return [besti, bestj, bestsize];
  }

  getMatchingBlocks(): Block[] {
    if (this.blocks) return this.blocks;
    const la = this.a.length;
    const lb = this.b.length;
    const queue: [number, number, number, number][] = [[0, la, 0, lb]];
    const found: Block[] = [];
    while (queue.length) {
      const [alo, ahi, blo, bhi] = queue.pop()!;
      const x = this.findLongestMatch(alo, ahi, blo, bhi);
      const [i, j, k] = x;
      if (!k) continue;
      found.push(x);
      if (alo < i && blo < j) queue.push([alo, i, blo, j]);
      if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
    }
    found.sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]);

    let [i1, j1, k1] = [0, 0, 0];
    const merged: Block[] = [];
    for (const [i2, j2, k2] of found) {
      if (i1 + k1 === i2 && j1 + k1 === j2) {
        k1 += k2;
      } else {
        if (k1) merged.push([i1, j1, k1]);
        [i1, j1, k1] = [i2, j2, k2];
      }
    }
    if (k1) merged.push([i1, j1, k1]);
    merged.push([la, lb, 0]);
    this.blocks = merged;
    return merged;
  }

  getOpcodes(): Opcode[] {
    let i = 0;
    let j = 0;
    const answer: Opcode[] = [];
    for (const [ai, bj, size] of this.getMatchingBlocks()) {
      const tag: Tag | null = i < ai && j < bj ? "replace" : i < ai ? "delete" : j < bj ? "insert" : null;
      if (tag) answer.push([tag, i, ai, j, bj]);
      i = ai + size;
      j = bj + size;
      if (size) answer.push(["equal", ai, i, bj, j]);
    }
    return answer;
  }

  ratio(): number {
    const matches = this.getMatchingBlocks().reduce((sum, block) => sum + block[2], 0);
    return calculateRatio(matches, this.a.length + this.b.length);
  }
}

function calculateRatio(matches: number, length: number): number {
  return length ? (2 * matches) / length : 1;
}

/** threshold 以上なら `ratio()`、届かなければ 0。上限値で足切りしてから本計算する。 */
export function ratioFrom<T>(a: readonly T[], b: readonly T[], threshold: number): number {
  const total = a.length + b.length;
  if (calculateRatio(Math.min(a.length, b.length), total) < threshold) return 0;
  const avail = new Map<T, number>();
  for (const x of b) avail.set(x, (avail.get(x) ?? 0) + 1);
  let matches = 0;
  for (const x of a) {
    const n = avail.get(x) ?? 0;
    if (n > 0) matches++;
    avail.set(x, n - 1);
  }
  if (calculateRatio(matches, total) < threshold) return 0;
  const ratio = new SequenceMatcher(a, b).ratio();
  return ratio >= threshold ? ratio : 0;
}
