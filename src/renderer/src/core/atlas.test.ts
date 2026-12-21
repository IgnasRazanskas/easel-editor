import { describe, expect, it } from 'vitest';
import { packAtlas } from './atlas';

describe('packing a texture atlas', () => {
  it('keeps animation order even when packing by size, with a gutter on every side', () => {
    const images = Array.from({ length: 75 }, (_, i) => ({
      name: 'icon' + (i % 10),
      width: 1 + (i % 19),
      height: 1 + (i % 17),
    }));
    const { width, height, frames } = packAtlas(images);
    expect(frames).toHaveLength(images.length);
    expect(new Set(frames.map((f) => f.name)).size).toBe(images.length);
    const occupied = new Set<number>();
    frames.forEach(({ rect: [x, y, w, h] }, i) => {
      expect([w, h]).toEqual([images[i]!.width, images[i]!.height]);
      expect(x > 0 && y > 0 && x + w < width && y + h < height).toBe(true);
      for (let j = y - 1; j <= y + h; j++)
        for (let k = x - 1; k <= x + w; k++) {
          const key = j * width + k;
          if (occupied.has(key)) throw new Error('overlap');
          occupied.add(key);
        }
    });
  });
  it('widens rows when necessary and refuses oversize images', () => {
    const image = { name: 'hero', width: 100, height: 2500 };
    expect(packAtlas(Array.from({ length: 20 }, () => image)).height).toBe(2502);
    expect(() => packAtlas([{ ...image, width: 4095 }])).toThrow(/4096/);
  });
});
