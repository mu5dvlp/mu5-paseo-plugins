import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, join, relative, sep } from "node:path";

/**
 * Finds the icon Paseo picks automatically from a repository.
 * Copied from the Paseo daemon's logic (not a public API); it may drift from Paseo.
 */

const ICON_PATTERNS = [
  "favicon.svg",
  "favicon.png",
  "favicon-*.svg",
  "favicon-*.png",
  "favico.svg",
  "favico.png",
  "icon.svg",
  "icon.png",
  "app-icon.svg",
  "app-icon.png",
  "apple-touch-icon.png",
  "apple-touch-icon-*.png",
  "icon-*.png",
  "android-chrome-*.png",
  "safari-pinned-tab.svg",
  "mstile-*.png",
  "logo.svg",
  "logo.png",
  "favicon.ico",
  "favico.ico",
];
const PRIORITY_DIRS = ["public", "static", "priv/static", "assets", "images", "img"];
const MONOREPO_PACKAGE_DIRS = ["packages", "apps"];
const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".output",
  "coverage",
  ".cache",
  "vendor",
  "src",
  "lib",
  "test",
  "tests",
  "__tests__",
]);
const MAX_DEPTH = 3;
const MAX_ICON_BYTES = 32 * 1024;

const PATTERN_REGEXES = ICON_PATTERNS.map(
  (pattern) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`),
);

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function readDir(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
}

async function findIconInDir(dir: string): Promise<string | null> {
  const entries = await readDir(dir);
  for (const regex of PATTERN_REGEXES) {
    for (const entry of entries) {
      if (regex.test(entry) && (await isFile(join(dir, entry)))) return join(dir, entry);
    }
  }
  return null;
}

async function searchDirRecursively(dir: string, maxDepth: number, depth = 0): Promise<string | null> {
  if (depth > maxDepth) return null;
  const found = await findIconInDir(dir);
  if (found) return found;
  for (const entry of await readDir(dir)) {
    if (IGNORED_DIRS.has(entry)) continue;
    const sub = join(dir, entry);
    if (!(await isDirectory(sub))) continue;
    const result = await searchDirRecursively(sub, maxDepth, depth + 1);
    if (result) return result;
  }
  return null;
}

async function searchPriorityDirs(base: string, maxDepth: number): Promise<string | null> {
  for (const name of PRIORITY_DIRS) {
    const dir = join(base, name);
    if (!(await isDirectory(dir))) continue;
    const found = await searchDirRecursively(dir, maxDepth);
    if (found) return found;
  }
  return null;
}

async function findProjectIcon(root: string, maxDepth = MAX_DEPTH): Promise<string | null> {
  const prioritized = await searchPriorityDirs(root, maxDepth - 1);
  if (prioritized) return prioritized;
  for (const group of MONOREPO_PACKAGE_DIRS) {
    const groupDir = join(root, group);
    if (!(await isDirectory(groupDir))) continue;
    for (const name of await readDir(groupDir)) {
      const packageDir = join(groupDir, name);
      if (!(await isDirectory(packageDir))) continue;
      const found = (await searchPriorityDirs(packageDir, maxDepth - 1)) ?? (await findIconInDir(packageDir));
      if (found) return found;
    }
  }
  return findIconInDir(root);
}

function pngSize(b: Buffer): { w: number; h: number } | null {
  return b.length >= 24 ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null;
}

function jpegSize(b: Buffer): { w: number; h: number } | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = b[i + 1]!;
    if (marker >= 0xc0 && marker <= 0xc2) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    if (marker === 0xff || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += marker === 0xff ? 1 : 2;
      continue;
    }
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

function gifSize(b: Buffer): { w: number; h: number } | null {
  return b.length >= 10 ? { w: b.readUInt16LE(6), h: b.readUInt16LE(8) } : null;
}

function webpSize(b: Buffer): { w: number; h: number } | null {
  if (b.length < 30) return null;
  const kind = b.subarray(12, 16).toString("ascii");
  if (kind === "VP8 ") return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (kind === "VP8L") {
    const bits = b.readUInt32LE(21);
    return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (kind === "VP8X") return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  return null;
}

type Mime = "image/png" | "image/jpeg" | "image/gif" | "image/webp" | "image/x-icon" | "image/svg+xml";

function sniffMime(b: Buffer, path: string): Mime | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 4 && b.subarray(0, 4).toString("ascii") === "GIF8") return "image/gif";
  if (b.length >= 12 && b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP")
    return "image/webp";
  if (b.length >= 4 && b.readUInt32LE(0) === 0x00010000) return "image/x-icon";
  switch (extname(path).toLowerCase()) {
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".gif":
      return "image/gif";
    case ".webp":
      return "image/webp";
    case ".ico":
      return "image/x-icon";
    default:
      return null;
  }
}

/** The largest PNG frame inside an ICO file, if any. */
function largestIcoPng(b: Buffer): Buffer | null {
  if (b.length < 6) return null;
  const count = b.readUInt16LE(4);
  let best: { size: number; data: Buffer } | null = null;
  for (let n = 0; n < count; n += 1) {
    const at = 6 + n * 16;
    if (at + 16 > b.length) break;
    const size = b[at]! === 0 ? 256 : b[at]!;
    const dataSize = b.readUInt32LE(at + 8);
    const offset = b.readUInt32LE(at + 12);
    if (offset + dataSize > b.length) continue;
    const data = b.subarray(offset, offset + dataSize);
    if (sniffMime(data, "") !== "image/png") continue;
    if (!best || size > best.size) best = { size, data };
  }
  return best?.data ?? null;
}

function isSquare(b: Buffer, mime: Mime): boolean {
  if (mime === "image/svg+xml" || mime === "image/x-icon") return true;
  const size =
    mime === "image/png" ? pngSize(b) : mime === "image/jpeg" ? jpegSize(b) : mime === "image/gif" ? gifSize(b) : webpSize(b);
  return size !== null && size.w > 0 && size.w === size.h;
}

function inside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel) && !rel.startsWith(`..${sep}`);
}

/** Returns a data URI for the icon Paseo would pick for the repository at `rootPath`, or null. */
export async function findAutomaticIconUri(rootPath: string): Promise<string | null> {
  if (!isAbsolute(rootPath)) return null;
  try {
    const found = await findProjectIcon(rootPath);
    if (!found) return null;
    const [realRoot, realFile] = await Promise.all([realpath(rootPath), realpath(found)]);
    if (!inside(realRoot, realFile)) return null;
    const info = await stat(realFile);
    if (!info.isFile() || info.size === 0 || info.size > MAX_ICON_BYTES) return null;
    let bytes = await readFile(realFile);
    let mime = sniffMime(bytes, realFile);
    if (!mime) return null;
    if (mime === "image/x-icon") {
      const png = largestIcoPng(bytes);
      if (png) {
        bytes = Buffer.from(png);
        mime = "image/png";
      }
    }
    if (!isSquare(bytes, mime)) return null;
    return `data:${mime};base64,${bytes.toString("base64")}`;
  } catch (error) {
    console.error(`automatic project icon failed: ${String(error)}`);
    return null;
  }
}
