/**
 * The window that the UI view shows Overlay Screens for. It is only a preview: nothing of it is in the
 * scene, and the Resolution of the Screens stays as it is.
 */
export interface UiSize {
  width: number;
  height: number;
}

export const UI_SIZE_LIMITS = { min: 50, max: 10_000 } as const;

/** The longer side divided by the shorter one. */
export const UI_ASPECTS: readonly (readonly [name: string, ratio: number])[] = [
  ['16:9', 16 / 9],
  ['16:10', 16 / 10],
  ['4:3', 4 / 3],
  ['3:2', 3 / 2],
  ['21:9', 21 / 9],
  ['19.5:9', 19.5 / 9],
  ['20:9', 20 / 9],
  ['1:1', 1],
];

/** All in landscape. */
export const UI_RESOLUTIONS: readonly (UiSize & { name: string })[] = [
  { name: 'HD', width: 1280, height: 720 },
  { name: 'Full HD', width: 1920, height: 1080 },
  { name: 'QHD', width: 2560, height: 1440 },
  { name: '4K', width: 3840, height: 2160 },
  { name: 'Steam Deck', width: 1280, height: 800 },
  { name: 'Android phone', width: 2400, height: 1080 },
  { name: 'iPhone 16', width: 2556, height: 1179 },
  { name: 'iPad Air', width: 2360, height: 1640 },
];

/** The shorter side of a window that is only chosen by its aspect ratio. */
const SHORT_SIDE = 1080;

export function sizeOfAspect(ratio: number): UiSize {
  return { width: Math.round(SHORT_SIDE * ratio), height: SHORT_SIDE };
}

/** A size turned so that it is upright, or so that it is not. */
export function turned({ width, height }: UiSize, isPortrait: boolean): UiSize {
  const [short, long] = [Math.min(width, height), Math.max(width, height)];
  return isPortrait ? { width: short, height: long } : { width: long, height: short };
}

/** Whole pixels within the limits. */
export function clampUiSize({ width, height }: UiSize): UiSize {
  const clamp = (n: number): number =>
    Math.min(UI_SIZE_LIMITS.max, Math.max(UI_SIZE_LIMITS.min, Math.round(n)));
  return { width: clamp(width), height: clamp(height) };
}

/** Reads a size from a file. Null, which is the Resolution of each Screen, if it is not valid. */
export function parseUiSize(value: unknown): UiSize | null {
  if (typeof value !== 'object' || value === null) return null;
  const { width, height } = value as Record<string, unknown>;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  return clampUiSize({ width: width as number, height: height as number });
}

/** The window after dragging one of its handles by `delta` pixels. Its middle stays where it is. */
export function dragUiSize(
  { width, height }: UiSize,
  handle: { x: number; y: number },
  delta: readonly [number, number],
): UiSize {
  return clampUiSize({
    width: width + 2 * handle.x * delta[0],
    height: height + 2 * handle.y * delta[1],
  });
}

/** How many pixels of a window one unit of a Screen that covers it takes, as the engine does it. */
export function overlayScale(
  { width, height }: UiSize,
  resolution: readonly [number, number],
  scaleBlend: number,
): number {
  const x = Math.log2(width / resolution[0]);
  const y = Math.log2(height / resolution[1]);
  return 2 ** (x * (1 - scaleBlend) + y * scaleBlend);
}
