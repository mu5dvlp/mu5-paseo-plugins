import type { MediaHandler } from "./types.ts";

export const audio: MediaHandler = {
  kind: "audio",
  load: "onDemand",
  source: String.raw`function (el, ctx) { return ctx.mountPlayer(el, ctx); }`,
};
