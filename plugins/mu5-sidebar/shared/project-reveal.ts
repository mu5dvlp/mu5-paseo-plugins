import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { PROJECT_ID_PATTERN } from "./project-remove";

/** Shows a project's root folder in Finder on the daemon machine (macOS only). */
export const projectRevealRpc = defineRpc({
  name: "project.reveal",
  input: z.object({ projectId: z.string().regex(PROJECT_ID_PATTERN) }),
  output: z.object({ revealed: z.boolean(), error: z.string().nullable() }),
});
