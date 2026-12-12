import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** Project ids look like `prj_3d787bfd2d1b6a1d`. Also checked on the server. */
export const PROJECT_ID_PATTERN = /^prj_[A-Za-z0-9]+$/;

/** Removes a project (and its workspaces) from Paseo by running the bundled paseo CLI on the daemon machine. */
export const projectRemoveRpc = defineRpc({
  name: "project.remove",
  input: z.object({ projectId: z.string().regex(PROJECT_ID_PATTERN) }),
  output: z.object({ removed: z.boolean(), error: z.string().nullable() }),
});
