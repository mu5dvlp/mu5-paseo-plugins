import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { projectIconRpc } from "../shared/project-icon";
import { findAutomaticIconUri } from "./auto-icon";

const MAX_BYTES = 1024 * 1024;

function paseoHome(): string {
  return process.env.PASEO_HOME || join(homedir(), ".paseo");
}

function sniffMime(bytes: Buffer): string | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 6 && bytes.subarray(0, 6).toString("ascii").startsWith("GIF8")) return "image/gif";
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP")
    return "image/webp";
  if (bytes.length >= 4 && bytes.readUInt32LE(0) === 0x00010000) return "image/x-icon";
  const head = bytes.subarray(0, 256).toString("utf8").trimStart();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "image/svg+xml";
  return null;
}

/**
 * Custom icons: Paseo stores them at `<home>/projects/icons/<sha256(projectId)>.bin`.
 * Otherwise the icon Paseo picks from the repository is found by `findAutomaticIconUri`.
 * The project (root path, custom revision) is looked up on the daemon, never taken from the client.
 * Neither source is a public API: if they change this returns null and the client shows a fallback.
 */
export async function getProjectIcon(
  { projectId }: RpcInput<typeof projectIconRpc>,
  { paseo }: PluginHandlerContext,
): Promise<RpcOutput<typeof projectIconRpc>> {
  const { projects } = await paseo.projects.list();
  const project = projects.find((p) => p.projectId === projectId);
  if (!project) return { uri: null };
  if (project.projectCustomIconRevision) return { uri: await readCustomIcon(projectId) };
  return { uri: await findAutomaticIconUri(project.projectRootPath) };
}

async function readCustomIcon(projectId: string): Promise<string | null> {
  const file = join(paseoHome(), "projects", "icons", `${createHash("sha256").update(projectId).digest("hex")}.bin`);
  try {
    const bytes = await readFile(file);
    if (bytes.length === 0 || bytes.length > MAX_BYTES) return null;
    const mime = sniffMime(bytes);
    if (!mime) return null;
    return `data:${mime};base64,${bytes.toString("base64")}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error(`project icon read failed: ${String(error)}`);
    return null;
  }
}
