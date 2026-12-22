/** The size of the camera preview and the layout of its pixels. */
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

/**
 * The pixels read from the graphics card, whose first row is the bottom one, with the top row
 * first and nothing see-through.
 */
export function flipRows(
  pixels: Uint8Array,
  width: number,
  height: number,
): Uint8ClampedArray<ArrayBuffer> {
  const row = width * 4;
  const flipped = new Uint8ClampedArray(row * height);
  for (let y = 0; y < height; y++) {
    const from = (height - 1 - y) * row;
    flipped.set(pixels.subarray(from, from + row), y * row);
  }
  for (let alpha = 3; alpha < flipped.length; alpha += 4) flipped[alpha] = 255;
  return flipped;
}
