import { describe, expect, it } from 'vitest';
import { rectFromCorners, toDevicePixels } from './marquee';

describe('marquee', () => {
  it('normalizes corners dragged in any direction', () => {
    expect(rectFromCorners({ x: 50, y: 40 }, { x: 10, y: 80 }, 100, 100)).toEqual({
      x: 10,
      y: 40,
      width: 40,
      height: 40,
    });
  });

  it('clamps to the viewport', () => {
    expect(rectFromCorners({ x: -20, y: 10 }, { x: 150, y: 120 }, 100, 100)).toEqual({
      x: 0,
      y: 10,
      width: 100,
      height: 90,
    });
  });

  it('converts to device pixels covering the whole area', () => {
    expect(toDevicePixels({ x: 1.5, y: 2, width: 3, height: 0 }, 2)).toEqual({
      x: 3,
      y: 4,
      width: 6,
      height: 1,
    });
  });
});
