import type { PluginServerContext } from "@getpaseo/plugin/server";
import { listSchedules } from "./server/schedules";
import { schedulesRpc } from "./shared/schedules";

export default function contribute(server: PluginServerContext) {
  // スケジュールは公開 SDK に無いので paseo CLI から読む (docs/adr/0011)。失敗は画面側で「取得できない」と表示する。
  server.handle(schedulesRpc, async () => {
    try {
      return { ok: true as const, schedules: await listSchedules(), fetchedAt: new Date().toISOString() };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
    }
  });
  return () => {};
}
