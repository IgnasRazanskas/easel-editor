import { describe, expect, it } from 'vitest';
import { FRUSTUM_REACH, frustumLines } from './camera-frustum';

/** Half the width and height of the outline at the deepest end of the lines. */
function farthest(lines: readonly [number, number, number][]): {
  x: number;
  y: number;
  z: number;
} {
  const z = Math.min(...lines.map((p) => p[2]));
  const end = lines.filter((p) => p[2] === z);
  return { x: Math.max(...end.map((p) => p[0])), y: Math.max(...end.map((p) => p[1])), z };
}

describe('camera frustum', () => {
  it('has twelve edges', () => {
    expect(frustumLines(60, 0.1, 1000)).toHaveLength(24);
  });

  it('opens by the vertical field of view, as wide as the aspect ratio says', () => {
    const end = farthest(frustumLines(90, 1, 3, 2));
    expect(end.z).toBe(-3);
    expect(end.y).toBeCloseTo(3);
    expect(end.x).toBeCloseTo(6);
  });

  it('stops short of a distant far plane', () => {
    expect(farthest(frustumLines(60, 0.5, 1000)).z).toBe(-(0.5 + FRUSTUM_REACH));
  });
});
