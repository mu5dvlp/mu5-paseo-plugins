import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const commitSchema = z.object({
  hash: z.string(),
  parents: z.array(z.string()),
  refs: z.array(z.string()),
  author: z.string(),
  email: z.string(),
  timestamp: z.number(),
  subject: z.string(),
});

export type Commit = z.infer<typeof commitSchema>;

export const gitLogRpc = defineRpc({
  name: "git-graph.log",
  input: z.object({
    directory: z.string(),
    limit: z.number().int().min(1).max(5000),
    allBranches: z.boolean(),
  }),
  output: z.discriminatedUnion("ok", [
    z.object({
      ok: z.literal(true),
      head: z.string().nullable(),
      branch: z.string().nullable(),
      remotes: z.array(z.string()),
      commits: z.array(commitSchema),
      hasMore: z.boolean(),
    }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]),
});

export const DEFAULT_LIMIT = 300;
