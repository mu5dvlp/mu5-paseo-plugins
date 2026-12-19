import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** Per-device feature switches, edited from the plugin settings screen. */
export const sidebarOptions = defineSettings({
  id: "options",
  scope: "device",
  version: 2,
  // v1 had a single `textOverflow` for every name; seed the four per-text fields from it.
  migrate: (values, fromVersion) => {
    if (fromVersion >= 2 || typeof values !== "object" || values === null) return values;
    const { textOverflow, ...rest } = values as Record<string, unknown>;
    const overflow = textOverflow === "wrap" ? "wrap" : "truncate";
    return {
      ...rest,
      projectNameOverflow: overflow,
      workspaceNameOverflow: overflow,
      branchOverflow: overflow,
      pullRequestTitleOverflow: overflow,
    };
  },
  schema: z.object({
    /** Show the eye button on project headings that hides the project. Off by default. */
    showHideButton: z.boolean().default(false),
    /** Show the GitHub pull request of each workspace's branch (needs `gh` on the daemon machine). */
    showPullRequests: z.boolean().default(true),
    /** Long text: cut to one line with an ellipsis ("truncate", the default) or wrap onto more lines ("wrap"). */
    projectNameOverflow: z.enum(["truncate", "wrap"]).default("truncate"),
    workspaceNameOverflow: z.enum(["truncate", "wrap"]).default("truncate"),
    branchOverflow: z.enum(["truncate", "wrap"]).default("truncate"),
    pullRequestTitleOverflow: z.enum(["truncate", "wrap"]).default("truncate"),
    /** Scale of every text size in the sidebar view, as a string for SettingsSelect ("1" = 100%). */
    textScale: z.enum(["0.9", "1", "1.1", "1.2", "1.35", "1.5"]).default("1"),
  }),
});
