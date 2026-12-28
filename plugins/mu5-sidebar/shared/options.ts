import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** The workspace-name size in px that every other sidebar text size is proportioned to (scale = fontSize / BASE_FONT_SIZE). */
export const BASE_FONT_SIZE = 12;
export const MIN_FONT_SIZE = 9;
export const MAX_FONT_SIZE = 24;

/** Per-device feature switches, edited from the plugin settings screen. */
export const sidebarOptions = defineSettings({
  id: "options",
  scope: "device",
  version: 3,
  // v1 had a single `textOverflow` for every name; seed the four per-text fields from it.
  // v2 had `textScale` (a string multiplier); v3 replaced it with `fontSize` in px.
  migrate: (values, fromVersion) => {
    if (fromVersion >= 3 || typeof values !== "object" || values === null) return values;
    let current = values as Record<string, unknown>;
    if (fromVersion < 2) {
      const { textOverflow, ...rest } = current;
      const overflow = textOverflow === "wrap" ? "wrap" : "truncate";
      current = {
        ...rest,
        projectNameOverflow: overflow,
        workspaceNameOverflow: overflow,
        branchOverflow: overflow,
        pullRequestTitleOverflow: overflow,
      };
    }
    const { textScale, ...rest } = current;
    const scale = Number(textScale);
    if (typeof textScale !== "string" || !Number.isFinite(scale) || scale <= 0) return rest;
    return { ...rest, fontSize: Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(BASE_FONT_SIZE * scale))) };
  },
  schema: z.object({
    /** Show the eye button on project headings that hides the project. Off by default. */
    showHideButton: z.boolean().default(false),
    /** Show the GitHub pull request of each workspace's branch (needs `gh` on the daemon machine). */
    showPullRequests: z.boolean().default(true),
    /** Workspaces an agent in another workspace created (subagent worktrees): nest under it, leave out, or list as normal rows. */
    childWorkspaces: z.enum(["tree", "hide", "flat"]).default("tree"),
    /** Long text: cut to one line with an ellipsis ("truncate", the default) or wrap onto more lines ("wrap"). */
    projectNameOverflow: z.enum(["truncate", "wrap"]).default("truncate"),
    workspaceNameOverflow: z.enum(["truncate", "wrap"]).default("truncate"),
    branchOverflow: z.enum(["truncate", "wrap"]).default("truncate"),
    pullRequestTitleOverflow: z.enum(["truncate", "wrap"]).default("truncate"),
    /** Workspace-name text size in px; every other text size in the sidebar view scales with it. */
    fontSize: z.number().int().min(MIN_FONT_SIZE).max(MAX_FONT_SIZE).default(BASE_FONT_SIZE),
  }),
});
