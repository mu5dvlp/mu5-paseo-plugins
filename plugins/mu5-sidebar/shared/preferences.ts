import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** Per-device layout state. Keys are cross-host ref keys. */
export const layoutPreferences = defineSettings({
  id: "layout",
  scope: "device",
  version: 1,
  schema: z.object({
    /** Collapsed project keys, workspace keys whose nested children are folded, and FOLLOW_UP_GROUP. */
    collapsed: z.array(z.string()).default([]),
    /** Manual project order. Projects not listed go last. */
    projectOrder: z.array(z.string()).default([]),
    /** Manual workspace order per group (project key, PINNED_GROUP, or a parent workspace key). Unlisted go first. */
    workspaceOrder: z.record(z.string(), z.array(z.string())).default({}),
    /** Project keys hidden from the sidebar. Restored from the "Hidden projects" section. */
    hidden: z.array(z.string()).default([]),
  }),
});

export const PINNED_GROUP = "__pinned__";
/** Key in `collapsed` for the "対応中" (follow-up sessions) section. */
export const FOLLOW_UP_GROUP = "__follow-up__";
