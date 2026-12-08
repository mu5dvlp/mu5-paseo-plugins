import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** Reads the custom icon that Paseo stored for a project, as a data URI. */
export const projectIconRpc = defineRpc({
  name: "project_icon.get",
  input: z.object({ projectId: z.string().min(1) }),
  output: z.object({ uri: z.string().nullable() }),
});
