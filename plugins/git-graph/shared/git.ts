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

const okOnly = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

export const createTagRpc = defineRpc({
  name: "git-graph.tag.create",
  input: z.object({
    directory: z.string(),
    commit: z.string().max(64),
    name: z.string().min(1).max(255),
    /** Non-empty makes an annotated tag; empty makes a lightweight tag. */
    message: z.string().max(10000).default(""),
    /** Remote to push the new tag to, or null to keep it local. */
    pushTo: z.string().max(255).nullable().default(null),
  }),
  output: z.discriminatedUnion("ok", [
    /** pushError is set when the tag was created but the push failed. */
    z.object({ ok: z.literal(true), pushError: z.string().nullable() }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]),
});

export const deleteTagRpc = defineRpc({
  name: "git-graph.tag.delete",
  input: z.object({
    directory: z.string(),
    name: z.string().min(1).max(255),
    /** Remote to delete the tag from first, or null for a local-only delete. */
    remote: z.string().max(255).nullable().default(null),
  }),
  output: okOnly,
});

export const pushTagRpc = defineRpc({
  name: "git-graph.tag.push",
  input: z.object({
    directory: z.string(),
    name: z.string().min(1).max(255),
    remote: z.string().min(1).max(255),
  }),
  output: okOnly,
});

export const createBranchRpc = defineRpc({
  name: "git-graph.branch.create",
  input: z.object({
    directory: z.string(),
    commit: z.string().max(64),
    name: z.string().min(1).max(255),
    /** Switch to the new branch after creating it. */
    checkout: z.boolean().default(false),
  }),
  output: z.discriminatedUnion("ok", [
    /** switchError is set when the branch was created but switching to it failed. */
    z.object({ ok: z.literal(true), switchError: z.string().nullable() }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]),
});

export const checkoutBranchRpc = defineRpc({
  name: "git-graph.branch.checkout",
  input: z.object({
    directory: z.string(),
    /** Full ref name (refs/heads/... or refs/remotes/...). Checked against for-each-ref on the server. */
    ref: z.string().min(1).max(1024),
  }),
  output: okOnly,
});

export const deleteBranchRpc = defineRpc({
  name: "git-graph.branch.delete",
  input: z.object({
    directory: z.string(),
    /** Short name of a local branch. */
    name: z.string().min(1).max(255),
    /** Delete even when the branch is not merged (git branch -D). */
    force: z.boolean().default(false),
  }),
  output: okOnly,
});

export const cherryPickRpc = defineRpc({
  name: "git-graph.cherry-pick",
  input: z.object({
    directory: z.string(),
    commit: z.string().max(64),
  }),
  output: okOnly,
});

export const remoteSchema = z.object({
  name: z.string(),
  /** Fetch URL with credentials masked, or null when git reports none. */
  url: z.string().nullable(),
  /** Push URL with credentials masked. Null when it is the same as the fetch URL. */
  pushUrl: z.string().nullable(),
  /** True when credentials were masked, so `url` / `pushUrl` are not the stored values. */
  masked: z.boolean(),
});

export type Remote = z.infer<typeof remoteSchema>;

export const gitRemotesRpc = defineRpc({
  name: "git-graph.remotes",
  input: z.object({ directory: z.string() }),
  output: z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), remotes: z.array(remoteSchema) }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]),
});

const remoteName = z.string().min(1).max(255);
const remoteUrl = z.string().min(1).max(2048);

export const addRemoteRpc = defineRpc({
  name: "git-graph.remote.add",
  input: z.object({
    directory: z.string(),
    name: remoteName,
    url: remoteUrl,
    /** Fetch from the new remote after adding it. */
    fetch: z.boolean().default(false),
  }),
  output: z.discriminatedUnion("ok", [
    /** fetchError is set when the remote was added but the fetch failed. */
    z.object({ ok: z.literal(true), fetchError: z.string().nullable() }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]),
});

export const removeRemoteRpc = defineRpc({
  name: "git-graph.remote.remove",
  input: z.object({ directory: z.string(), name: remoteName }),
  output: okOnly,
});

export const renameRemoteRpc = defineRpc({
  name: "git-graph.remote.rename",
  input: z.object({ directory: z.string(), name: remoteName, newName: remoteName }),
  output: okOnly,
});

/** Changes the fetch URL (remote.<name>.url). A separate pushurl is left as it is. */
export const setRemoteUrlRpc = defineRpc({
  name: "git-graph.remote.set-url",
  input: z.object({ directory: z.string(), name: remoteName, url: remoteUrl }),
  output: okOnly,
});

export const fetchRemoteRpc = defineRpc({
  name: "git-graph.remote.fetch",
  input: z.object({ directory: z.string(), name: remoteName }),
  output: okOnly,
});
