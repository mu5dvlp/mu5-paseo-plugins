import type { PluginServerContext } from "@getpaseo/plugin/server";
import { trackFollowUpTurns } from "./server/follow-up";
import { getProjectIcon } from "./server/project-icon";
import { listPullRequests } from "./server/pull-requests";
import { removeProject } from "./server/project-remove";
import { projectIconRpc } from "./shared/project-icon";
import { pullRequestsRpc } from "./shared/pull-requests";
import { projectRemoveRpc } from "./shared/project-remove";

export default function contribute(server: PluginServerContext) {
  server.handle(projectIconRpc, getProjectIcon);
  server.handle(projectRemoveRpc, removeProject);
  server.handle(pullRequestsRpc, listPullRequests);
  trackFollowUpTurns(server);
  return () => {};
}
