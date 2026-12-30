// ワークスペース内に閉じたファイル読み取り。パスはワークスペース相対（区切りは /）。
import { open, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from "node:path";

export const MAX_BYTES = 4 * 1024 * 1024;
const HEAD_BYTES = 64 * 1024;
export const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function isOutside(rel: string): boolean {
  return !rel || rel === ".." || rel.startsWith("../") || isAbsolute(rel);
}

const toRelative = (root: string, path: string) => relative(root, path).split(sep).join("/");

/** 実体がワークスペース内にあるときだけ、その絶対パスを返す。 */
export async function realInside(root: string, path: string): Promise<string | null> {
  if (isAbsolute(path)) return null;
  try {
    const real = await realpath(join(root, path));
    return isOutside(toRelative(await realpath(root), real)) ? null : real;
  } catch {
    return null;
  }
}

export async function isFileInside(root: string, path: string): Promise<boolean> {
  const real = await realInside(root, path);
  if (!real) return false;
  return stat(real).then(
    (info) => info.isFile(),
    () => false,
  );
}

/** 読めなければ null。 */
export async function readInside(root: string, path: string): Promise<string | null> {
  const real = await realInside(root, path);
  if (!real) return null;
  try {
    const info = await stat(real);
    if (!info.isFile() || info.size > MAX_BYTES) return null;
    return decoder.decode(await readFile(real));
  } catch {
    return null;
  }
}

/** 先頭だけを読む。末尾の文字が切れても読めるように、厳密なデコードはしない。 */
export async function readHead(root: string, path: string): Promise<string | null> {
  const real = await realInside(root, path);
  if (!real) return null;
  try {
    const handle = await open(real, "r");
    try {
      const buffer = Buffer.alloc(HEAD_BYTES);
      const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
      return new TextDecoder("utf-8", { ignoreBOM: true }).decode(buffer.subarray(0, bytesRead));
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

/** クライアントから来たパス（相対でも絶対でも）を、ワークスペース相対にそろえる。外なら null。 */
export async function locate(root: string, input: string): Promise<string | null> {
  const absolute = resolve(root, input);
  const parent = await realpath(dirname(absolute)).catch(() => dirname(absolute));
  const rel = toRelative(await realpath(root), join(parent, basename(absolute)));
  return isOutside(rel) ? null : posix.normalize(rel);
}
