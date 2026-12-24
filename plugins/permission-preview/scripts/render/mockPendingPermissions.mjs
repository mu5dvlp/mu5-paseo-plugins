// client/usePendingPermissions の代わり。agentId をサンプル id として、その要求を返す。
import { SAMPLES } from "./samples.mjs";

const BY_ID = new Map(
  SAMPLES.map((s) => [s.id, s.commands.map((command, i) => ({ id: `${s.id}-${i}`, command, cwd: s.cwd }))]),
);

export function usePendingShellPermissions(agentId) {
  return BY_ID.get(agentId) ?? [];
}
