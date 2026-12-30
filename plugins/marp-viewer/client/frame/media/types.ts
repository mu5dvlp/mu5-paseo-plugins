import type { MediaKind } from "../../../shared/media.ts";

/**
 * フレーム内で動くメディアの表示ハンドラ。
 * `source` はページ内の JS の関数式 `function (el, ctx) { ...; return unmount; }`。
 * ctx = { asset, requestUrl(): Promise<url>, onProgress(fn), theme, mountPlayer(el, ctx) }
 */
export interface MediaHandler {
  kind: MediaKind;
  /** eager: スライドを出したら読み込む / onDemand: 利用者の操作で読み込む */
  load: "eager" | "onDemand";
  source: string;
}
