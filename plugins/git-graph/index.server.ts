import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readLog } from "./server/git";
import { gitLogRpc } from "./shared/git";

export default function contribute(server: PluginServerContext) {
  server.handle(gitLogRpc, readLog);
  return () => {};
}
