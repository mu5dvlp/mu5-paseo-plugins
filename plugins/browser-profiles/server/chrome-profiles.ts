// Chrome のプロファイル一覧と、Claude in Chrome 拡張の chrome.storage.local (LevelDB) から
// bridgeDeviceId などを読み取る。Node 組み込みのみ使い、Chrome のディレクトリは読み取り専用で扱う。
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

export const CLAUDE_EXTENSION_ID = "fcoeoabgfenejglbffodgkkbkcdhcgfn";
const WANTED_KEYS = ["bridgeDeviceId", "bridgeDisplayName", "bridgeDefaultDisplayName"] as const;
const WANTED = new Set<string>(WANTED_KEYS);

export function chromeDir(): string {
  return path.join(os.homedir(), "Library", "Application Support", "Google", "Chrome");
}

// ---------- Snappy (raw) ----------

function readVarint(buf: Uint8Array, pos: number): [number, number] {
  let result = 0;
  let mul = 1;
  for (let i = 0; i < 10; i++) {
    if (pos >= buf.length) throw new Error("varint out of range");
    const b = buf[pos++];
    result += (b & 0x7f) * mul;
    if ((b & 0x80) === 0) return [result, pos];
    mul *= 128;
  }
  throw new Error("varint too long");
}

export function snappyDecompress(src: Uint8Array): Uint8Array {
  const [outLen, start] = readVarint(src, 0);
  const out = new Uint8Array(outLen);
  let ip = start;
  let op = 0;
  while (ip < src.length) {
    const tag = src[ip++];
    const kind = tag & 3;
    if (kind === 0) {
      let len = (tag >> 2) + 1;
      if (len > 60) {
        const n = len - 60;
        len = 0;
        for (let i = 0; i < n; i++) len += src[ip + i] * 2 ** (8 * i);
        len += 1;
        ip += n;
      }
      if (ip + len > src.length || op + len > outLen) throw new Error("snappy literal overflow");
      out.set(src.subarray(ip, ip + len), op);
      ip += len;
      op += len;
    } else {
      let len: number;
      let offset: number;
      if (kind === 1) {
        len = 4 + ((tag >> 2) & 7);
        offset = ((tag >> 5) << 8) | src[ip++];
      } else if (kind === 2) {
        len = 1 + (tag >> 2);
        offset = src[ip] | (src[ip + 1] << 8);
        ip += 2;
      } else {
        len = 1 + (tag >> 2);
        offset = (src[ip] | (src[ip + 1] << 8) | (src[ip + 2] << 16) | (src[ip + 3] << 24)) >>> 0;
        ip += 4;
      }
      if (offset === 0 || offset > op || op + len > outLen) throw new Error("snappy bad copy");
      for (let i = 0; i < len; i++) out[op + i] = out[op - offset + i];
      op += len;
    }
  }
  if (op !== outLen) throw new Error("snappy length mismatch");
  return out;
}

// ---------- 収集 ----------

interface Entry {
  seq: number;
  type: number; // 1 = Put, 0 = Delete
  value: Uint8Array | null;
}
type Collected = Map<string, Entry>;

function offer(map: Collected, key: string, seq: number, type: number, value: Uint8Array | null): void {
  if (!WANTED.has(key)) return;
  const prev = map.get(key);
  if (!prev || seq >= prev.seq) map.set(key, { seq, type, value });
}

// ---------- LevelDB table (.ldb) ----------

function decodeHandle(buf: Uint8Array, pos: number): [number, number, number] {
  const [offset, p1] = readVarint(buf, pos);
  const [size, p2] = readVarint(buf, p1);
  return [offset, size, p2];
}

function readBlock(file: Buffer, offset: number, size: number): Uint8Array {
  const raw = file.subarray(offset, offset + size);
  const type = file[offset + size];
  if (type === 0) return raw;
  if (type === 1) return snappyDecompress(raw);
  throw new Error(`unknown block compression ${type}`);
}

function* blockEntries(block: Uint8Array): Generator<[Uint8Array, Uint8Array]> {
  if (block.length < 4) return;
  const dv = new DataView(block.buffer, block.byteOffset, block.byteLength);
  const numRestarts = dv.getUint32(block.length - 4, true);
  const end = block.length - 4 - numRestarts * 4;
  if (end < 0) throw new Error("bad block restarts");
  let pos = 0;
  let key = new Uint8Array(0);
  while (pos < end) {
    let shared: number;
    let nonShared: number;
    let valueLen: number;
    [shared, pos] = readVarint(block, pos);
    [nonShared, pos] = readVarint(block, pos);
    [valueLen, pos] = readVarint(block, pos);
    if (shared > key.length || pos + nonShared + valueLen > end) throw new Error("bad block entry");
    const next = new Uint8Array(shared + nonShared);
    next.set(key.subarray(0, shared), 0);
    next.set(block.subarray(pos, pos + nonShared), shared);
    key = next;
    pos += nonShared;
    yield [key, block.subarray(pos, pos + valueLen)];
    pos += valueLen;
  }
}

function readTable(file: Buffer, out: Collected): void {
  if (file.length < 48) throw new Error("table too small");
  const footer = file.subarray(file.length - 48);
  const [, , p] = decodeHandle(footer, 0); // metaindex
  const [idxOff, idxSize] = decodeHandle(footer, p);
  const index = readBlock(file, idxOff, idxSize);
  for (const [, handle] of blockEntries(index)) {
    const [off, size] = decodeHandle(handle, 0);
    const data = readBlock(file, off, size);
    for (const [ikey, value] of blockEntries(data)) {
      if (ikey.length < 8) continue;
      const ulen = ikey.length - 8;
      const key = Buffer.from(ikey.buffer, ikey.byteOffset, ulen).toString("utf8");
      if (!WANTED.has(key)) continue;
      const lo = ikey[ulen] | (ikey[ulen + 1] << 8) | (ikey[ulen + 2] << 16) | (ikey[ulen + 3] << 24);
      const hi = ikey[ulen + 4] | (ikey[ulen + 5] << 8) | (ikey[ulen + 6] << 16) | (ikey[ulen + 7] << 24);
      const type = lo & 0xff;
      // seq = (hi:lo) >> 8
      const seq = (hi >>> 0) * 2 ** 24 + ((lo >>> 8) & 0xffffff);
      offer(out, key, seq, type, type === 1 ? value : null);
    }
  }
}

// ---------- LevelDB log (.log) ----------

function readLog(file: Buffer, out: Collected): void {
  const BLOCK = 32768;
  let pending: Buffer[] = [];
  const records: Buffer[] = [];
  let pos = 0;
  while (pos + 7 <= file.length) {
    const blockRemain = BLOCK - (pos % BLOCK);
    if (blockRemain < 7) {
      pos += blockRemain;
      continue;
    }
    const length = file.readUInt16LE(pos + 4);
    const type = file[pos + 6];
    if (type === 0 && length === 0) {
      pos += blockRemain; // パディング
      continue;
    }
    const start = pos + 7;
    if (start + length > file.length) break; // 書き込み途中
    const chunk = file.subarray(start, start + length);
    pos = start + length;
    if (type === 1) {
      records.push(chunk);
      pending = [];
    } else if (type === 2) {
      pending = [chunk];
    } else if (type === 3) {
      pending.push(chunk);
    } else if (type === 4) {
      pending.push(chunk);
      records.push(Buffer.concat(pending));
      pending = [];
    }
  }
  for (const rec of records) {
    try {
      parseBatch(rec, out);
    } catch {
      // 壊れたレコードは無視
    }
  }
}

function parseBatch(rec: Buffer, out: Collected): void {
  if (rec.length < 12) return;
  const seq = rec.readUInt32LE(0) + rec.readUInt32LE(4) * 2 ** 32;
  const count = rec.readUInt32LE(8);
  let pos = 12;
  for (let i = 0; i < count && pos < rec.length; i++) {
    const type = rec[pos++];
    let klen: number;
    [klen, pos] = readVarint(rec, pos);
    const key = rec.subarray(pos, pos + klen).toString("utf8");
    pos += klen;
    if (type === 1) {
      let vlen: number;
      [vlen, pos] = readVarint(rec, pos);
      const value = rec.subarray(pos, pos + vlen);
      pos += vlen;
      offer(out, key, seq + i, 1, value);
    } else if (type === 0) {
      offer(out, key, seq + i, 0, null);
    } else {
      return;
    }
  }
}

// ---------- 公開 API ----------

/** プロファイルの Claude 拡張ストレージから、対象の 3 キーだけを読む。 */
export async function readClaudeExtensionStorage(profileDir: string): Promise<Record<string, unknown>> {
  const dir = path.join(profileDir, "Local Extension Settings", CLAUDE_EXTENSION_ID);
  const names = await fs.readdir(dir);
  const collected: Collected = new Map();
  for (const name of names) {
    if (!name.endsWith(".ldb") && !name.endsWith(".log") && !name.endsWith(".sst")) continue;
    let file: Buffer;
    try {
      file = await fs.readFile(path.join(dir, name));
    } catch {
      continue; // コンパクションで消えたなど
    }
    try {
      if (name.endsWith(".log")) readLog(file, collected);
      else readTable(file, collected);
    } catch {
      // 読めないファイルは飛ばす
    }
  }
  const result: Record<string, unknown> = {};
  for (const key of WANTED_KEYS) {
    const e = collected.get(key);
    if (!e || e.type !== 1 || !e.value) continue;
    const text = Buffer.from(e.value.buffer, e.value.byteOffset, e.value.byteLength).toString("utf8");
    try {
      result[key] = JSON.parse(text);
    } catch {
      result[key] = text;
    }
  }
  return result;
}

export interface ChromeProfile {
  dir: string;
  name: string;
  email: string;
  hasClaudeExtension: boolean;
  deviceId?: string;
  displayName?: string;
  defaultDisplayName?: string;
  error?: string;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

export async function listChromeProfiles(root: string = chromeDir()): Promise<ChromeProfile[]> {
  let info: Record<string, { name?: string; user_name?: string }> = {};
  try {
    const state = JSON.parse(await fs.readFile(path.join(root, "Local State"), "utf8"));
    info = state?.profile?.info_cache ?? {};
  } catch {
    return [];
  }
  const profiles = await Promise.all(
    Object.entries(info).map(async ([dir, v]): Promise<ChromeProfile> => {
      const profile: ChromeProfile = {
        dir,
        name: v?.name ?? dir,
        email: v?.user_name ?? "",
        hasClaudeExtension: false,
      };
      try {
        const extDir = path.join(root, dir, "Local Extension Settings", CLAUDE_EXTENSION_ID);
        const exists = await fs.stat(extDir).then((s) => s.isDirectory(), () => false);
        if (!exists) return profile;
        profile.hasClaudeExtension = true;
        const data = await readClaudeExtensionStorage(path.join(root, dir));
        profile.deviceId = str(data.bridgeDeviceId);
        profile.displayName = str(data.bridgeDisplayName);
        profile.defaultDisplayName = str(data.bridgeDefaultDisplayName);
      } catch (e) {
        profile.error = e instanceof Error ? e.message : String(e);
      }
      return profile;
    }),
  );
  return profiles;
}
