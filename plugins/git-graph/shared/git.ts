import { defineRpc, defineSettings } from "@getpaseo/plugin";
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

/**
 * Which refs the graph shows.
 * - all: every local branch, remote branch, and tag, plus HEAD
 * - head: HEAD only
 * - custom: the listed full ref names (refs/heads/..., refs/remotes/...)
 */
export const selectionSchema = z.object({
  mode: z.enum(["all", "head", "custom"]),
  refs: z.array(z.string().max(1024)).max(1000).default([]),
});

export type BranchSelection = z.infer<typeof selectionSchema>;

export const DEFAULT_SELECTION: BranchSelection = { mode: "all", refs: [] };

/** Branch selection per repository, keyed by the project root path. Stored on the daemon host. */
export const branchSettings = defineSettings({
  id: "branches",
  scope: "host",
  version: 1,
  schema: z.object({
    repos: z.record(z.string(), selectionSchema).default({}),
  }),
});

export const branchSchema = z.object({
  /** Full ref name, e.g. refs/heads/main or refs/remotes/origin/main. */
  ref: z.string(),
  /** Short name, e.g. main or origin/main. */
  name: z.string(),
  kind: z.enum(["local", "remote"]),
  current: z.boolean(),
  /** Full ref name of the upstream branch, for local branches that track one. */
  upstream: z.string().nullable(),
});

export type Branch = z.infer<typeof branchSchema>;

export const gitBranchesRpc = defineRpc({
  name: "git-graph.branches",
  input: z.object({ directory: z.string() }),
  output: z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), branches: z.array(branchSchema) }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]),
});

export const gitLogRpc = defineRpc({
  name: "git-graph.log",
  input: z.object({
    directory: z.string(),
    limit: z.number().int().min(1).max(5000),
    selection: selectionSchema,
  }),
  output: z.discriminatedUnion("ok", [
    z.object({
      ok: z.literal(true),
      head: z.string().nullable(),
      branch: z.string().nullable(),
      remotes: z.array(z.string()),
      commits: z.array(commitSchema),
      hasMore: z.boolean(),
      /** Selected refs that no longer exist in the repository. */
      missingRefs: z.array(z.string()),
      /** True when none of the selected refs exist and HEAD was shown instead. */
      fellBackToHead: z.boolean(),
    }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]),
});

export const DEFAULT_LIMIT = 300;
