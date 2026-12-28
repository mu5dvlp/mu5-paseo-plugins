import type { FollowUpStatus } from "../shared/follow-up";

const statusColors = {
  running: { onLight: "#1d4ed8", onDark: "#93c5fd" },
  waiting: { onLight: "#52525b", onDark: "#d4d4d8" },
  permission: { onLight: "#9a3412", onDark: "#fdba74" },
  unread: { onLight: "#6d28d9", onDark: "#c4b5fd" },
  error: { onLight: "#b91c1c", onDark: "#fca5a5" },
  draft: { onLight: "#9d174d", onDark: "#f9a8d4" },
  reply: { onLight: "#115e59", onDark: "#5eead4" },
} as const satisfies Record<FollowUpStatus, { onLight: string; onDark: string }>;

function luminance(color: string): number {
  const hex = color.replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, "#$1$1$2$2$3$3");
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return NaN;
  const [red, green, blue] = [1, 3, 5].map((index) => {
    const channel = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: number, second: number): number {
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** The variant of a light/dark colour pair that stands out more on `background`. */
export function contrastingColor(
  { onLight, onDark }: { onLight: string; onDark: string },
  background: string,
  baseBackground = background,
): string {
  const row = luminance(background);
  const surface = Number.isNaN(row) ? luminance(baseBackground) : row;
  return contrast(surface, luminance(onDark)) > contrast(surface, luminance(onLight)) ? onDark : onLight;
}

export function followUpLabelColor(status: FollowUpStatus, background: string, baseBackground: string): string {
  return contrastingColor(statusColors[status], background, baseBackground);
}
