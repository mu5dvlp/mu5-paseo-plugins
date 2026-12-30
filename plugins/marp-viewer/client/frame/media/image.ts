import type { MediaHandler } from "./types.ts";

export const image: MediaHandler = {
  kind: "image",
  load: "eager",
  source: String.raw`function (el, ctx) {
  ctx.requestUrl().then(function (url) { el.src = url; }, function () { el.alt = "画像を読み込めません: " + ctx.asset.path; el.removeAttribute("src"); });
  return function () {};
}`,
};
