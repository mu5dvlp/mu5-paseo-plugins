import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readBranches, readLog } from "./server/git";
import { gitBranchesRpc, gitLogRpc } from "./shared/git";

export default function contribute(server: PluginServerContext) {
  server.handle(gitLogRpc, readLog);
  server.handle(gitBranchesRpc, readBranches);
  return () => {};
}
