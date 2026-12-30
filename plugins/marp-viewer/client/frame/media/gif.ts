import type { MediaHandler } from "./types.ts";

// 今は画像と同じ (そのまま動く)。再生 / 停止の UI はここに足す
export const gif: MediaHandler = {
  kind: "gif",
  load: "eager",
  source: String.raw`function (el, ctx) {
  ctx.requestUrl().then(function (url) { el.src = url; }, function () { el.alt = "画像を読み込めません: " + ctx.asset.path; el.removeAttribute("src"); });
  return function () {};
}`,
};
