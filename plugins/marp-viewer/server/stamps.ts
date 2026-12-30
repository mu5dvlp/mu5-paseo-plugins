import { stat } from "node:fs/promises";

/** 監視対象の絶対パス → 読んだ時点の mtime と大きさ */
export type Stamps = Map<string, string>;

export async function stampOf(path: string): Promise<string> {
  try {
    const info = await stat(path);
    return `${info.mtimeMs}:${info.size}`;
  } catch {
    return "-";
  }
}
