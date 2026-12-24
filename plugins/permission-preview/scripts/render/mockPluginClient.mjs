// @getpaseo/plugin/client の代わり（コンポーネントが実行時に使うのは useAgent だけ）。
import { AGENT_CWD } from "./samples.mjs";

export function useAgent(agentId, select) {
  return select({ id: agentId, cwd: AGENT_CWD });
}
