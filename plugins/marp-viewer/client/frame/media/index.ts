import { audio } from "./audio.ts";
import { gif } from "./gif.ts";
import { image } from "./image.ts";
import type { MediaHandler } from "./types.ts";
import { video } from "./video.ts";

/** メディアの表示ハンドラの登録簿。種類を足すときはここに 1 行足す */
export const MEDIA_HANDLERS: readonly MediaHandler[] = [image, gif, video, audio];
