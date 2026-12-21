import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../core/math';
import {
  boundsOf,
  closestPoint,
  constrain,
  gridOffset,
  nearestOnEdge,
  normalTowards,
  perpendicularTo,
  snapToGrid,
  snapToSteps,
  type Constraint,
  type EdgeView,
} from './snap-math';

const free: Constraint = { kind: 'free' };
const line = (...direction: Vec3): Constraint => ({ kind: 'line', direction });
const plane = (...normal: Vec3): Constraint => ({ kind: 'plane', normal });
const HALF = Math.SQRT1_2;

function expectPoint(actual: Readonly<Vec3> | undefined, expected: Vec3): void {
  expect(actual).toBeDefined();
  actual!.forEach((value, i) => expect(value).toBeCloseTo(expected[i]!, 6));
}

describe('constrain', () => {
  it('keeps what the handle allows of a move', () => {
    expectPoint(constrain([1, 2, 3], free), [1, 2, 3]);
    expectPoint(constrain([1, 2, 3], line(0, 1, 0)), [0, 2, 0]);
    expectPoint(constrain([1, 2, 3], plane(0, 1, 0)), [1, 0, 3]);
    expectPoint(constrain([2, 0, 0], line(HALF, 0, HALF)), [1, 0, 1]);
  });
});

describe('snapToSteps and snapToGrid', () => {
  it('count from where the move started, or from the origin of the world', () => {
    expectPoint(snapToSteps([0.3, 0, 0], [1.9, 0.4, -0.6], 1), [2.3, 0, -1]);
    expectPoint(snapToGrid([1.9, 0.4, -0.6], 1), [2, 0, -1]);
    expectPoint(snapToGrid([1.9, 0.4, -0.6], 0.25), [2, 0.5, -0.5]);
  });
});

describe('gridOffset', () => {
  it('puts a point on the grid, wherever it started', () => {
    const start: Vec3 = [0.3, 0.5, -0.2];
    expectPoint(gridOffset([0.9, 0, 0], free, [start], 1), [0.7, 0.5, 0.2]);
    // An arrow leaves the other axes alone.
    expectPoint(gridOffset([0.9, 0, 0], line(1, 0, 0), [start], 1), [0.7, 0, 0]);
    expectPoint(gridOffset([0.9, 0, 0.9], plane(0, 1, 0), [start], 0.5), [0.7, 0, 0.7]);
  });

  it('takes the nearer side of a box on each axis', () => {
    // 0.8 wide: its left side is at 0.1 and its right side at 0.9.
    const box: Vec3[] = [
      [0.1, 0, 0],
      [0.9, 0, 0],
    ];
    expectPoint(gridOffset([0.05, 0, 0], line(1, 0, 0), box, 1), [0.1, 0, 0]);
    expectPoint(gridOffset([-0.05, 0, 0], line(1, 0, 0), box, 1), [-0.1, 0, 0]);
  });

  it('stays on a turned axis or plane, with what changes the most on the grid', () => {
    const along: Vec3 = [0.8, 0, 0.6];
    expectPoint(gridOffset([0.8, 0, 0.6], line(...along), [[0.5, 0, 0]], 1), [0.5, 0, 0.375]);

    const normal: Vec3 = [0.6, 0.8, 0];
    const move = gridOffset([0.8, -0.6, 0.3], plane(...normal), [[0, 0, 0.1]], 1);
    expectPoint(move, [1, -0.75, -0.1]);
  });
});

describe('points of the selection', () => {
  const corners = [0, 0, 0, 2, 0, 0, 2, 1, 0];

  it('finds the closest one and the box around them', () => {
    expectPoint(closestPoint(corners, [3, 0.9, 0]), [2, 1, 0]);
    expect(boundsOf(corners)).toEqual([
      [0, 0, 0],
      [2, 1, 0],
    ]);
  });

  it('goes straight across to an edge, from the nearest point beside it', () => {
    const across = perpendicularTo(corners, [5, -1, 0], [5, 3, 0]);
    // Both corners at x = 2 are as near; the first is taken.
    expectPoint(across?.from, [2, 0, 0]);
    expectPoint(across?.foot, [5, 0, 0]);
    expectPoint(perpendicularTo(corners, [5, 0.5, 0], [5, 3, 0])?.from, [2, 1, 0]);
    expect(perpendicularTo(corners, [5, 2, 0], [5, 3, 0])).toBeNull();
    expect(perpendicularTo(corners, [5, 2, 0], [5, 2, 0])).toBeNull();
  });
});

describe('nearestOnEdge', () => {
  /** Looks along -Z from the origin; a point one unit away and one to the right is at x = 100. */
  const view = (isOrthographic: boolean): EdgeView => ({
    near: 0.1,
    isOrthographic,
    project: ([x, y, z]) => {
      const scale = isOrthographic ? 100 : 100 / -z;
      return { x: x * scale, y: -y * scale, depth: -z };
    },
  });

  it('finds the point under the pointer on an edge that goes away from the camera', () => {
    // From (100, 0) on screen to (25, 0): halfway on screen is not halfway on the edge.
    const hit = nearestOnEdge(view(false), [1, 0, -1], [1, 0, -4], 50, 10)!;
    expectPoint(hit.position, [1, 0, -2]);
    expect(hit.pixels).toBeCloseTo(10);
    expect(hit.depth).toBeCloseTo(2);
    expectPoint(nearestOnEdge(view(true), [0, 0, -1], [1, 0, -4], 50, 0)?.position, [0.5, 0, -2.5]);
  });

  it('stops at the ends', () => {
    const hit = nearestOnEdge(view(false), [0, 0, -1], [1, 0, -1], 130, 40)!;
    expectPoint(hit.position, [1, 0, -1]);
    expect(hit.pixels).toBeCloseTo(50);
  });

  it('cuts off what is behind the camera', () => {
    const hit = nearestOnEdge(view(false), [1, 0, 3], [1, 0, -4], 50, 0)!;
    expectPoint(hit.position, [1, 0, -2]);
    expect(nearestOnEdge(view(false), [1, 0, 3], [1, 0, 1], 50, 0)).toBeNull();
  });
});

describe('normalTowards', () => {
  it('is on the side that is looked at', () => {
    const triangle: [Vec3, Vec3, Vec3] = [
      [0, 0, 0],
      [3, 0, 0],
      [0, 0, 3],
    ];
    expectPoint(normalTowards([0, -1, 0], ...triangle), [0, 1, 0]);
    expectPoint(normalTowards([0.6, 0.8, 0], ...triangle), [0, -1, 0]);
  });
});
