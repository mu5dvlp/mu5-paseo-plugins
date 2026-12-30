import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

export interface Resolved {
  /** 実体のパス (読み出しはこれを使う) */
  real: string;
  /** symlink を辿らないパス */
  full: string;
  /** ワークスペースからの相対パス (`/` 区切り) */
  rel: string;
}

export type ResolveResult = { ok: true; file: Resolved } | { ok: false; reason: "outside" | "missing"; full: string };

export function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** `input` (相対または絶対) を解決し、実体がワークスペース内にあるものだけ通す。 */
export async function resolveInside(root: string, input: string, base = root): Promise<ResolveResult> {
  const full = resolve(base, input);
  if (input.includes("\0")) return { ok: false, reason: "outside", full };
  const realRoot = await realpath(root);
  let real: string;
  try {
    real = await realpath(full);
  } catch {
    const inside = isInside(resolve(root), full) || isInside(realRoot, full);
    return { ok: false, reason: inside ? "missing" : "outside", full };
  }
  if (!isInside(realRoot, real)) return { ok: false, reason: "outside", full };
  const lexicalRoot = isInside(resolve(root), full) ? resolve(root) : isInside(realRoot, full) ? realRoot : null;
  const rel = lexicalRoot ? relative(lexicalRoot, full) : relative(realRoot, real);
  return { ok: true, file: { real, full, rel: rel.split(sep).join("/") } };
}
