import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const PULL_REQUEST_STATES = ["open", "draft", "merged", "closed"] as const;

const pullRequestItem = z.object({
  number: z.number(),
  title: z.string(),
  url: z.string(),
  state: z.enum(PULL_REQUEST_STATES),
  headRefName: z.string(),
  updatedAt: z.string(),
});

/** Lists the project's GitHub pull requests by running `gh pr list` on the daemon. */
export const pullRequestsRpc = defineRpc({
  name: "pull_requests.list",
  input: z.object({ projectId: z.string().min(1) }),
  output: z.object({
    pullRequests: z.array(pullRequestItem),
    error: z.string().nullable(),
  }),
});

/** Fetches one pull request by number (manually linked ones) with `gh pr view`. */
export const pullRequestRpc = defineRpc({
  name: "pull_request.get",
  input: z.object({ projectId: z.string().min(1), number: z.number().int().positive() }),
  output: z.object({
    pullRequest: pullRequestItem.nullable(),
    error: z.string().nullable(),
  }),
});
