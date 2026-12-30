import type { HtmlFrameHandle } from "@getpaseo/plugin/client/ui";

// HtmlFrame の 1 メッセージの上限は 4 MB。日本語 (1 文字 3 バイト) でも超えない長さで分ける
const CHUNK = 1_000_000;
let sequence = 0;

export function postToFrame(frame: HtmlFrameHandle | null, message: object): void {
  if (!frame) return;
  const data = JSON.stringify(message);
  // base64 の塊 (ASCII のみ) はそのまま通る
  if (data.length <= CHUNK * 1.1) return frame.postMessage(message);
  const parts: string[] = [];
  for (let start = 0; start < data.length; ) {
    let end = Math.min(start + CHUNK, data.length);
    // サロゲートペアの途中では切らない
    const last = data.charCodeAt(end - 1);
    if (end < data.length && last >= 0xd800 && last <= 0xdbff) end--;
    parts.push(data.slice(start, end));
    start = end;
  }
  const id = ++sequence;
  parts.forEach((part, i) => frame.postMessage({ t: "chunk", id, i, n: parts.length, data: part }));
}
