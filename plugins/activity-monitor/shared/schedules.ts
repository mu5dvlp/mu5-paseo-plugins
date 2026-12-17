import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const scheduleSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  status: z.string(),
  /** 表示用の周期。`every 30m` / `cron 0 9 * * *` など。 */
  cadence: z.string(),
  /** 次の実行 (ISO 8601)。無ければ null。 */
  nextRunAt: z.string().nullable(),
  lastRunAt: z.string().nullable(),
});
export type ScheduleItem = z.infer<typeof scheduleSchema>;

export const schedulesRpc = defineRpc({
  name: "activity.schedules",
  input: z.object({}),
  output: z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), schedules: z.array(scheduleSchema), fetchedAt: z.string() }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]),
});
