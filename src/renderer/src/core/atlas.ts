import type { SpriteFrame } from '../../../shared/sprites';
import { uniqueName } from './naming';

export interface AtlasImage {
  name: string;
  width: number;
  height: number;
}

export function frame(name: string, rect: SpriteFrame['rect']): SpriteFrame {
  return { name, rect, pivot: [0.5, 0.5], border: [0, 0, 0, 0] };
}

const LIMIT = 4096;

/** Pack tallest first in rows, leaving a pixel around each image for filtering.
 * The frame order stays independent of placement. */
export function packAtlas(images: AtlasImage[]): {
  width: number;
  height: number;
  frames: SpriteFrame[];
} {
  const entries = images.map(({ width, height }, i) => ({
    width: width + 2,
    height: height + 2,
    i,
  }));
  entries.sort((a, b) => b.height - a.height || b.width - a.width);
  const area = entries.reduce((sum, image) => sum + image.width * image.height, 0);
  const widest = entries.reduce((n, image) => Math.max(n, image.width), 0);
  let rowWidth = Math.min(LIMIT, Math.max(widest, Math.ceil(Math.sqrt(area))));
  while (entries.length && widest <= LIMIT && area <= LIMIT ** 2) {
    let x = 0,
      y = 0,
      rowHeight = 0,
      used = 0;
    const rects: SpriteFrame['rect'][] = [];
    for (const { width, height, i } of entries) {
      if (x + width > rowWidth) {
        y += rowHeight;
        x = rowHeight = 0;
      }
      rects[i] = [x + 1, y + 1, width - 2, height - 2];
      x += width;
      used = Math.max(used, x);
      rowHeight = Math.max(rowHeight, height);
    }
    const height = y + rowHeight;
    if (height <= LIMIT) {
      const names = new Set<string>();
      const frames = images.map((image, i) => {
        const name = names.has(image.name) ? uniqueName(image.name, names) : image.name;
        names.add(name);
        return frame(name, rects[i]!);
      });
      return { width: used, height, frames };
    }
    if (rowWidth === LIMIT) break;
    rowWidth = Math.min(LIMIT, Math.ceil(rowWidth * 1.5));
  }
  throw new Error(
    'These images do not fit in a 4096 × 4096 atlas. Select fewer or smaller images.',
  );
}
