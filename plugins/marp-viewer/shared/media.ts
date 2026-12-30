export type MediaKind = "image" | "gif" | "video" | "audio" | "font";

export interface MediaType {
  mime: string;
  kind: MediaKind;
}

/** 読み出してよい拡張子の一覧。asset.read はこの表にあるものしか返さない。 */
export const MEDIA_TYPES: Readonly<Record<string, MediaType>> = {
  png: { mime: "image/png", kind: "image" },
  apng: { mime: "image/apng", kind: "image" },
  jpg: { mime: "image/jpeg", kind: "image" },
  jpeg: { mime: "image/jpeg", kind: "image" },
  webp: { mime: "image/webp", kind: "image" },
  avif: { mime: "image/avif", kind: "image" },
  svg: { mime: "image/svg+xml", kind: "image" },
  bmp: { mime: "image/bmp", kind: "image" },
  ico: { mime: "image/x-icon", kind: "image" },
  gif: { mime: "image/gif", kind: "gif" },
  mp4: { mime: "video/mp4", kind: "video" },
  m4v: { mime: "video/mp4", kind: "video" },
  mov: { mime: "video/quicktime", kind: "video" },
  webm: { mime: "video/webm", kind: "video" },
  ogv: { mime: "video/ogg", kind: "video" },
  mp3: { mime: "audio/mpeg", kind: "audio" },
  m4a: { mime: "audio/mp4", kind: "audio" },
  aac: { mime: "audio/aac", kind: "audio" },
  wav: { mime: "audio/wav", kind: "audio" },
  ogg: { mime: "audio/ogg", kind: "audio" },
  opus: { mime: "audio/ogg", kind: "audio" },
  flac: { mime: "audio/flac", kind: "audio" },
  woff: { mime: "font/woff", kind: "font" },
  woff2: { mime: "font/woff2", kind: "font" },
  ttf: { mime: "font/ttf", kind: "font" },
  otf: { mime: "font/otf", kind: "font" },
};

export function mediaTypeOf(path: string): MediaType | null {
  const ext = /\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase();
  return ext && Object.hasOwn(MEDIA_TYPES, ext) ? MEDIA_TYPES[ext]! : null;
}
