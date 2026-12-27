/** The sizes of the pictures of cameras and the layout of their pixels. */
import type { GameSettings } from '../../../shared/game-settings';

export interface Size {
  width: number;
  height: number;
}

const MAX_WIDTH = 320;
const MAX_WIDTH_SHARE = 0.4;
const MAX_HEIGHT_SHARE = 0.35;
/** Smaller than this, on either side, the picture shows nothing of use. */
const MIN_SIDE = 32;

/**
 * The size of the preview in a view of this size, in CSS pixels, with the given width over height,
 * or null if the view is too small for it.
 */
export function previewSize(viewWidth: number, viewHeight: number, aspect: number): Size | null {
  const width = Math.min(
    MAX_WIDTH,
    viewWidth * MAX_WIDTH_SHARE,
    viewHeight * MAX_HEIGHT_SHARE * aspect,
  );
  const size = { width: Math.round(width), height: Math.round(width / aspect) };
  return size.width >= MIN_SIDE && size.height >= MIN_SIDE ? size : null;
}

/** The longest side that the picture of the Game panel is drawn with, so that it stays quick. */
const MAX_GAME_SIDE = 2560;

/**
 * The size of the game's picture in a panel of this size, which is what the game would be there:
 * its size on the screen in CSS pixels, and the pixels it is drawn with. Null if the panel is too
 * small for it.
 * @param pixelRatio Screen pixels per CSS pixel.
 */
export function gamePictureSize(
  viewWidth: number,
  viewHeight: number,
  { width, height, resolution, fillMode, maxPixelRatio }: GameSettings,
  pixelRatio: number,
): { css: Size; pixels: Size } | null {
  if (viewWidth < MIN_SIDE || viewHeight < MIN_SIDE) return null;
  let css = { width: viewWidth, height: viewHeight };
  if (fillMode !== 'fill-window') {
    const fit = Math.min(viewWidth / width, viewHeight / height);
    const scale = fillMode === 'none' ? Math.min(1, fit) : fit;
    css = { width: Math.round(width * scale), height: Math.round(height * scale) };
  }
  const drawn = resolution === 'fixed' ? { width, height } : css;
  const ratio = Math.min(pixelRatio, maxPixelRatio);
  const scale = Math.min(ratio, MAX_GAME_SIDE / Math.max(drawn.width, drawn.height));
  const pixels = {
    width: Math.max(1, Math.round(drawn.width * scale)),
    height: Math.max(1, Math.round(drawn.height * scale)),
  };
  return { css, pixels };
}

/**
 * The pixels of a camera's part of a picture, from the top left.
 * @param rect Its `rect`, whose y is measured from the bottom.
 */
export function areaInPicture(
  { x, y, z, w }: { x: number; y: number; z: number; w: number },
  picture: Size,
): Size & { x: number; y: number } {
  const left = Math.round(x * picture.width);
  const top = Math.round((1 - y - w) * picture.height);
  return {
    x: left,
    y: top,
    width: Math.max(1, Math.round((x + z) * picture.width) - left),
    height: Math.max(1, Math.round((1 - y) * picture.height) - top),
  };
}

/**
 * The pixels read from the graphics card, whose first row is the bottom one, with the top row
 * first.
 * @param isOpaque Makes nothing see-through. Else the colors, which the card gives as much dimmed
 *   as they are see-through, are brought to their own strength.
 */
export function flipRows(
  pixels: Uint8Array,
  width: number,
  height: number,
  isOpaque = true,
): Uint8ClampedArray<ArrayBuffer> {
  const row = width * 4;
  const flipped = new Uint8ClampedArray(row * height);
  for (let y = 0; y < height; y++) {
    const from = (height - 1 - y) * row;
    flipped.set(pixels.subarray(from, from + row), y * row);
  }
  for (let alpha = 3; alpha < flipped.length; alpha += 4) {
    if (isOpaque) {
      flipped[alpha] = 255;
      continue;
    }
    const strength = flipped[alpha]!;
    if (strength === 0 || strength === 255) continue;
    for (let color = alpha - 3; color < alpha; color++) {
      flipped[color] = (flipped[color]! * 255) / strength;
    }
  }
  return flipped;
}
