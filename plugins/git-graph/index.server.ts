import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readBranches, readLog } from "./server/git";
import { createTag, deleteTag, pushTag } from "./server/tags";
import {
  branchSettings,
  createTagRpc,
  deleteTagRpc,
  gitBranchesRpc,
  gitLogRpc,
  pushTagRpc,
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
  return () => {};
}
