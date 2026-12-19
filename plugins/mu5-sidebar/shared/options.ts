import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** Per-device feature switches, edited from the plugin settings screen. */
export const sidebarOptions = defineSettings({
  id: "options",
  scope: "device",
  version: 1,
  schema: z.object({
    /** Show the eye button on project headings that hides the project. Off by default. */
    showHideButton: z.boolean().default(false),
    /** Show the GitHub pull request of each workspace's branch (needs `gh` on the daemon machine). */
    showPullRequests: z.boolean().default(true),
    /** Long names: cut to one line with an ellipsis ("truncate", the default) or wrap onto more lines ("wrap"). */
    textOverflow: z.enum(["truncate", "wrap"]).default("truncate"),
  }),
});
