import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const PULL_REQUEST_STATES = ["open", "draft", "merged", "closed"] as const;

/** Lists the project's GitHub pull requests by running `gh pr list` on the daemon. */
export const pullRequestsRpc = defineRpc({
  name: "pull_requests.list",
  input: z.object({ projectId: z.string().min(1) }),
  output: z.object({
    pullRequests: z.array(
      z.object({
        number: z.number(),
        title: z.string(),
        url: z.string(),
        state: z.enum(PULL_REQUEST_STATES),
        headRefName: z.string(),
        updatedAt: z.string(),
        /** Issue numbers this pull request closes (`closingIssuesReferences`). */
        closingIssues: z.array(z.number()),
      }),
    ),
    error: z.string().nullable(),
  }),
});
