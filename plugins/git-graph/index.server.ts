import type { PluginServerContext } from "@getpaseo/plugin/server";
import { checkoutBranch, createBranch, deleteBranch } from "./server/branches";
import { cherryPick } from "./server/cherryPick";
import { readBranches, readLog } from "./server/git";
import {
  addRemote,
  fetchRemote,
  readRemotes,
  removeRemote,
  renameRemote,
  setRemoteUrl,
} from "./server/remotes";
import { createTag, deleteTag, pushTag } from "./server/tags";
import {
  addRemoteRpc,
  branchSettings,
  checkoutBranchRpc,
  cherryPickRpc,
  createBranchRpc,
  createTagRpc,
  deleteBranchRpc,
  deleteTagRpc,
  fetchRemoteRpc,
  gitBranchesRpc,
  gitLogRpc,
  gitRemotesRpc,
  pushTagRpc,
  removeRemoteRpc,
  renameRemoteRpc,
  setRemoteUrlRpc,
} from "./shared/git";

export default function contribute(server: PluginServerContext) {
  // Host-scoped settings are persisted by the daemon only when registered here; without it the
  // client's useSettings never becomes "ready" and saving the branch selection does nothing.
  server.registerSettings(branchSettings);
  server.handle(gitLogRpc, readLog);
  server.handle(gitBranchesRpc, readBranches);
  server.handle(createTagRpc, createTag);
  server.handle(deleteTagRpc, deleteTag);
  server.handle(pushTagRpc, pushTag);
  server.handle(createBranchRpc, createBranch);
  server.handle(checkoutBranchRpc, checkoutBranch);
  server.handle(deleteBranchRpc, deleteBranch);
  server.handle(cherryPickRpc, cherryPick);
  server.handle(gitRemotesRpc, readRemotes);
  server.handle(addRemoteRpc, addRemote);
  server.handle(removeRemoteRpc, removeRemote);
  server.handle(renameRemoteRpc, renameRemote);
  server.handle(setRemoteUrlRpc, setRemoteUrl);
  server.handle(fetchRemoteRpc, fetchRemote);
  return () => {};
}
