export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The rectangle spanned by two corners, clamped to a `width` × `height` area. */
export function rectFromCorners(
  a: { x: number; y: number },
  b: { x: number; y: number },
  width: number,
  height: number,
): Rect {
  const clampX = (v: number): number => Math.max(0, Math.min(width, v));
  const clampY = (v: number): number => Math.max(0, Math.min(height, v));
  const x0 = clampX(Math.min(a.x, b.x));
  const y0 = clampY(Math.min(a.y, b.y));
  const x1 = clampX(Math.max(a.x, b.x));
  const y1 = clampY(Math.max(a.y, b.y));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Scales a rectangle in CSS pixels to device pixels, rounding outwards. */
export function toDevicePixels(rect: Rect, ratio: number): Rect {
  const x = Math.floor(rect.x * ratio);
  const y = Math.floor(rect.y * ratio);
  return {
    x,
    y,
    width: Math.max(1, Math.ceil((rect.x + rect.width) * ratio) - x),
    height: Math.max(1, Math.ceil((rect.y + rect.height) * ratio) - y),
  };
}
