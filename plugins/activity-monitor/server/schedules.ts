import { execCommand } from "@getpaseo/plugin/server";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ScheduleItem } from "../shared/schedules";

const TIMEOUT_MS = 10_000;

/** デーモンの PATH が最小構成のときに探す、paseo CLI の一般的な場所。 */
function fallbackPaths(): string[] {
  return [
    join(homedir(), ".local", "bin", "paseo"),
    "/opt/homebrew/bin/paseo",
    "/usr/local/bin/paseo",
    "/Applications/Paseo.app/Contents/Resources/bin/paseo",
  ];
}

function isEnoent(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ENOENT";
}

async function runPaseo(args: string[]): Promise<string> {
  const options = { timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, NO_COLOR: "1" } };
  try {
    return (await execCommand("paseo", args, options)).stdout;
  } catch (error) {
    if (!isEnoent(error)) throw error;
    const fallback = fallbackPaths().find((candidate) => existsSync(candidate));
    if (!fallback) throw new Error("paseo コマンドが見つかりません");
    return (await execCommand(fallback, args, options)).stdout;
  }
}

function str(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function describeCadence(cadence: unknown): string {
  if (typeof cadence !== "object" || cadence === null) return "";
  const c = cadence as { type?: unknown; everyMs?: unknown; expression?: unknown };
  if (c.type === "every" && typeof c.everyMs === "number") {
    const minutes = Math.round(c.everyMs / 60_000);
    return minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} 時間ごと` : `${minutes} 分ごと`;
  }
  if (c.type === "cron" && typeof c.expression === "string") return `cron ${c.expression}`;
  return "";
}

/** `paseo schedule ls --all --json` の出力を読む。配列でも `{ schedules: [...] }` でも受ける。 */
export function parseSchedules(stdout: string): ScheduleItem[] {
  const parsed: unknown = JSON.parse(stdout);
  const list = Array.isArray(parsed) ? parsed : (parsed as { schedules?: unknown } | null)?.schedules;
  if (!Array.isArray(list)) throw new Error("スケジュールの出力を読めませんでした");
  const items: ScheduleItem[] = [];
  for (const raw of list) {
    if (typeof raw !== "object" || raw === null) continue;
    const r = raw as Record<string, unknown>;
    const id = str(r.id);
    if (!id) continue;
    items.push({
      id,
      name: str(r.name),
      status: str(r.status) ?? "unknown",
      cadence: describeCadence(r.cadence),
      nextRunAt: str(r.nextRunAt),
      lastRunAt: str(r.lastRunAt),
    });
  }
  return items;
}

export async function listSchedules(): Promise<ScheduleItem[]> {
  return parseSchedules(await runPaseo(["schedule", "ls", "--all", "--json"]));
}
