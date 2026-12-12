import type { PluginServerContext } from "@getpaseo/plugin/server";
import { getProjectIcon } from "./server/project-icon";
import { removeProject } from "./server/project-remove";
import { projectIconRpc } from "./shared/project-icon";
import { projectRemoveRpc } from "./shared/project-remove";

export default function contribute(server: PluginServerContext) {
  server.handle(projectIconRpc, getProjectIcon);
  server.handle(projectRemoveRpc, removeProject);
  return () => {};
}
