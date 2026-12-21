import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../core/math';
import {
  distinctVertices,
  nearestOnScreen,
  rayMesh,
  rayTriangle,
  transformPositions,
} from './vertex-snap';

describe('rayTriangle', () => {
  const a: Vec3 = [0, 0, 0];
  const b: Vec3 = [1, 0, 0];
  const c: Vec3 = [0, 0, 1];

  it('hits a triangle from either side', () => {
    expect(rayTriangle([0.2, 5, 0.2], [0, -1, 0], a, b, c)).toBeCloseTo(5);
    expect(rayTriangle([0.2, -2, 0.2], [0, 1, 0], a, b, c)).toBeCloseTo(2);
  });

  it('misses beside, behind and along the triangle', () => {
    expect(rayTriangle([0.8, 5, 0.8], [0, -1, 0], a, b, c)).toBeNull();
    expect(rayTriangle([0.2, 5, 0.2], [0, 1, 0], a, b, c)).toBeNull();
    expect(rayTriangle([-1, 0, 0.2], [1, 0, 0], a, b, c)).toBeNull();
  });
});

describe('rayMesh', () => {
  // Two planes of two triangles each, one above the other.
  const quad = (y: number): number[] => [0, y, 0, 1, y, 0, 1, y, 1, 0, y, 1];
  const positions = [...quad(0), ...quad(1)];
  const indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];

  it('gives the triangles the ray goes through, nearest first', () => {
    expect(rayMesh([0.7, 3, 0.2], [0, -1, 0], positions, indices)).toEqual([
      { distance: 2, triangle: 2 },
      { distance: 3, triangle: 0 },
    ]);
    expect(rayMesh([0.2, -1, 0.7], [0, 1, 0], positions, indices)).toEqual([
      { distance: 1, triangle: 1 },
      { distance: 2, triangle: 3 },
    ]);
    expect(rayMesh([2, 3, 2], [0, -1, 0], positions, indices)).toEqual([]);
  });

  it('takes every three vertices as a triangle without indices', () => {
    expect(rayMesh([0.6, 3, 0.2], [0, -1, 0], [0, 0, 0, 1, 0, 0, 1, 0, 1], null)).toEqual([
      { distance: 3, triangle: 0 },
    ]);
  });
});

describe('transformPositions', () => {
  it('scales, then moves', () => {
    // Columns: scale 2 on x, moved by (10, 20, 30).
    const matrix = [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 20, 30, 1];
    expect([...transformPositions([1, 2, 3, -1, 0, 0], matrix)]).toEqual([12, 22, 33, 8, 20, 30]);
  });
});

describe('distinctVertices', () => {
  it('leaves out corners that faces repeat', () => {
    const vertices = distinctVertices([0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0.0000001, 0]);
    expect(vertices).toEqual([
      [0, 0, 0],
      [1, 0, 0],
    ]);
  });
});

describe('nearestOnScreen', () => {
  it('orders the points near the pointer, leaving out those behind the camera or too far', () => {
    const points = [
      { x: 10, y: 10, depth: 5 },
      { x: 2, y: 1, depth: 5 },
      { x: 1, y: 1, depth: -1 },
      { x: 100, y: 100, depth: 5 },
    ];
    expect(nearestOnScreen(points, 0, 0, 50)).toEqual([1, 0]);
    expect(nearestOnScreen(points, 0, 0)).toEqual([1, 0, 3]);
  });
});
