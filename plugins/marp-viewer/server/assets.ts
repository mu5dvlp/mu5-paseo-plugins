import { open } from "node:fs/promises";
import { mediaTypeOf } from "../shared/media.ts";
import { resolveInside } from "./paths.ts";
import { MAX_ASSET_BYTES } from "./render.ts";

/** base64 にして約 1 MB。そのままフレームへ 1 メッセージで流せる大きさ */
export const ASSET_CHUNK_BYTES = 768 * 1024;

export async function readAssetChunk(
  root: string,
  path: string,
  offset: number,
): Promise<{ ok: true; base64: string; nextOffset: number | null } | { ok: false; error: string }> {
  if (!mediaTypeOf(path)) return { ok: false, error: "対応していない形式です" };
  const found = await resolveInside(root, path);
  if (!found.ok) return { ok: false, error: found.reason === "missing" ? "ファイルが見つかりません" : "ワークスペースの外は読み込めません" };
  // symlink の先が対象外の形式 (.env など) のこともある
  if (!mediaTypeOf(found.file.real)) return { ok: false, error: "対応していない形式です" };
  let handle;
  try {
    handle = await open(found.file.real, "r");
    const info = await handle.stat();
    if (!info.isFile()) return { ok: false, error: "ファイルではありません" };
    if (info.size > MAX_ASSET_BYTES) return { ok: false, error: "ファイルが大きすぎます (200 MB まで)" };
    const buffer = Buffer.alloc(Math.max(0, Math.min(ASSET_CHUNK_BYTES, info.size - offset)));
    let read = 0;
    while (read < buffer.length) {
      const { bytesRead } = await handle.read(buffer, read, buffer.length - read, offset + read);
      if (!bytesRead) break;
      read += bytesRead;
    }
    const next = offset + read;
    return { ok: true, base64: buffer.subarray(0, read).toString("base64"), nextOffset: read && next < info.size ? next : null };
  } catch {
    return { ok: false, error: "ファイルを読み込めませんでした" };
  } finally {
    await handle?.close();
  }
}
