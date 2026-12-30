import type { PluginServerContext } from "@getpaseo/plugin/server";
import { trackFollowUpTurns } from "./server/follow-up";
import { getProjectIcon } from "./server/project-icon";
import { getPullRequest, listPullRequests } from "./server/pull-requests";
import { removeProject } from "./server/project-remove";
import { revealProject } from "./server/project-reveal";
import { projectIconRpc } from "./shared/project-icon";
import { pullRequestRpc, pullRequestsRpc } from "./shared/pull-requests";
import { projectRemoveRpc } from "./shared/project-remove";
import { projectRevealRpc } from "./shared/project-reveal";

export default function contribute(server: PluginServerContext) {
  server.handle(projectIconRpc, getProjectIcon);
  server.handle(projectRemoveRpc, removeProject);
  server.handle(projectRevealRpc, revealProject);
  server.handle(pullRequestsRpc, listPullRequests);
  server.handle(pullRequestRpc, getPullRequest);
  trackFollowUpTurns(server);
  return () => {};
}
