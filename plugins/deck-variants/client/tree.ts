// 本家とバリアントの親子関係。循環があっても止まるように、訪問済みを必ず見る。
import type { VariantNode } from "../shared/variants";

export type TreeRow = { node: VariantNode; depth: number };

export const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export const folderOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), 0));

function childrenOf(nodes: VariantNode[]): Map<string, VariantNode[]> {
  const map = new Map<string, VariantNode[]>();
  for (const node of nodes) {
    if (node.base === null) continue;
    const list = map.get(node.base);
    if (list) list.push(node);
    else map.set(node.base, [node]);
  }
  return map;
}

function walk(children: Map<string, VariantNode[]>, node: VariantNode, depth: number, seen: Set<string>, out: TreeRow[]) {
  if (seen.has(node.path)) return;
  seen.add(node.path);
  out.push({ node, depth });
  for (const child of children.get(node.path) ?? []) walk(children, child, depth + 1, seen, out);
}

export function buildTree(nodes: VariantNode[]): TreeRow[] {
  const children = childrenOf(nodes);
  const seen = new Set<string>();
  const out: TreeRow[] = [];
  // 本家から辿れないもの（循環）は、残りを最上位に出す
  for (const node of [...nodes.filter((n) => n.kind === "origin"), ...nodes]) walk(children, node, 0, seen, out);
  return out;
}

/** 指定したファイルの下にあるバリアント。直下が depth 0。 */
export function descendants(nodes: VariantNode[], path: string): TreeRow[] {
  const children = childrenOf(nodes);
  const seen = new Set([path]);
  const out: TreeRow[] = [];
  for (const child of children.get(path) ?? []) walk(children, child, 0, seen, out);
  return out;
}

/** 本家から指定したファイルまで。 */
export function lineage(nodes: VariantNode[], path: string): { chain: VariantNode[]; cycle: boolean } {
  const byPath = new Map(nodes.map((n) => [n.path, n]));
  const seen = new Set<string>();
  const chain: VariantNode[] = [];
  let node = byPath.get(path);
  while (node && !seen.has(node.path)) {
    seen.add(node.path);
    chain.unshift(node);
    node = node.base === null ? undefined : byPath.get(node.base);
  }
  return { chain, cycle: !!node };
}

/** 一致した行と、その祖先を残す。 */
export function filterRows(rows: TreeRow[], query: string): TreeRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  const keep = new Set<number>();
  const stack: number[] = [];
  rows.forEach((row, i) => {
    stack.length = row.depth;
    stack[row.depth] = i;
    if (row.node.path.toLowerCase().includes(q)) for (const index of stack) keep.add(index);
  });
  return rows.filter((_, i) => keep.has(i));
}
