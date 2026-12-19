/** Scale a text size (fontSize / lineHeight) by the sidebar's 「文字の大きさ」 setting. */
export function scaled(textScale: number, size: number): number {
  return Math.round(size * textScale);
}
