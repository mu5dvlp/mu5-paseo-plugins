import type { PluginServerContext } from "@getpaseo/plugin/server";
import { getProjectIcon } from "./server/project-icon";
import { projectIconRpc } from "./shared/project-icon";

export default function contribute(server: PluginServerContext) {
  server.handle(projectIconRpc, getProjectIcon);
  return () => {};
}
