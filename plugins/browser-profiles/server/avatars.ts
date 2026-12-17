import { promises as fs } from "node:fs";
import path from "node:path";
import { chromeDir } from "./chrome-profiles";

/** 1 枚あたりの上限。Chrome は 256×256 の PNG（100KB 前後）を保存する。これを超えるものは送らない。 */
const MAX_BYTES = 512 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export interface ProfileAvatar {
  /** `data:image/png;base64,...`。画像が無い・読めないときは省く。 */
  image?: string;
  /** Chrome のプロファイル色（`#rrggbb`）。 */
  color?: string;
}

type InfoEntry = { gaia_picture_file_name?: unknown; profile_highlight_color?: unknown; default_avatar_fill_color?: unknown };

/** Chrome の色（符号付き 32bit の ARGB）を `#rrggbb` にする。 */
function toHex(value: unknown): string | undefined {
  if (typeof value !== "number" || !Number.isInteger(value)) return undefined;
  return `#${((value >>> 0) & 0xffffff).toString(16).padStart(6, "0")}`;
}

/** プロファイルのディレクトリ名として安全か（パスの外に出ないか）。 */
function isSafeDir(dir: string): boolean {
  return dir !== "" && dir !== "." && dir !== ".." && !dir.includes("/") && !dir.includes("\\");
}

async function readPicture(root: string, dir: string, fileName: string): Promise<string | undefined> {
  if (!isSafeDir(dir) || !isSafeDir(fileName)) return undefined;
  try {
    const file = path.join(root, dir, fileName);
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size > MAX_BYTES) return undefined;
    const bytes = await fs.readFile(file);
    if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return undefined;
    return `data:image/png;base64,${bytes.toString("base64")}`;
  } catch {
    return undefined;
  }
}

/** 全プロファイルの画像と色。Chrome のファイルは読むだけ。 */
export async function listProfileAvatars(root: string = chromeDir()): Promise<Record<string, ProfileAvatar>> {
  let info: Record<string, InfoEntry> = {};
  try {
    const state = JSON.parse(await fs.readFile(path.join(root, "Local State"), "utf8"));
    info = state?.profile?.info_cache ?? {};
  } catch {
    return {};
  }
  const entries = await Promise.all(
    Object.entries(info).map(async ([dir, v]): Promise<[string, ProfileAvatar]> => {
      const fileName = typeof v?.gaia_picture_file_name === "string" ? v.gaia_picture_file_name : "Google Profile Picture.png";
      const image = await readPicture(root, dir, fileName);
      const color = toHex(v?.profile_highlight_color) ?? toHex(v?.default_avatar_fill_color);
      return [dir, { ...(image ? { image } : {}), ...(color ? { color } : {}) }];
    }),
  );
  return Object.fromEntries(entries);
}
