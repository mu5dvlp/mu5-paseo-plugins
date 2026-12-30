import type { MediaHandler } from "./types.ts";

export const video: MediaHandler = {
  kind: "video",
  load: "onDemand",
  source: String.raw`function (el, ctx) { return ctx.mountPlayer(el, ctx); }`,
};
