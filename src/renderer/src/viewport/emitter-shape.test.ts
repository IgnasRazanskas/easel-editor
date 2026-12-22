import { GraphNode, Vec3 as PcVec3 } from 'playcanvas';
import { expect, it } from 'vitest';
import {
  closestOnLine,
  EMITTER_HANDLES,
  emitterLines,
  emitterMatrix,
  handlePoint,
  resizeEmitter,
  type EmitterShape,
} from './emitter-shape';

const sphere: EmitterShape = { shape: 'sphere', radius: 2, extents: [1, 1, 1] };
const box: EmitterShape = { shape: 'box', radius: 2, extents: [2, 4, 6] };

it('outlines a sphere at its radius and a box at half its widths', () => {
  for (const point of emitterLines(sphere)) expect(Math.hypot(...point)).toBeCloseTo(2);
  const edges = emitterLines(box);
  expect(edges).toHaveLength(24);
  for (const point of edges) expect(point.map(Math.abs)).toEqual([1, 2, 3]);
});

it('puts a handle at both ends of each axis', () => {
  expect(EMITTER_HANDLES).toHaveLength(6);
  expect(handlePoint(sphere, { axis: 1, sign: -1 })).toEqual([0, -2, 0]);
  expect(handlePoint(box, { axis: 2, sign: 1 })).toEqual([0, 0, 3]);
});

it('resizes around the centre, within the limits and in whole steps while snapping', () => {
  const handle = { axis: 1, sign: 1 } as const;
  expect(resizeEmitter(sphere, handle, 0.12345)).toEqual({ emitterRadius: 2.123 });
  expect(resizeEmitter(sphere, handle, -5)).toEqual({ emitterRadius: 0 });
  expect(resizeEmitter(sphere, handle, 0.6, 0.5)).toEqual({ emitterRadius: 2.5 });
  expect(resizeEmitter(box, handle, 1)).toEqual({ emitterExtents: [2, 6, 6] });
  expect(resizeEmitter(box, handle, 2000)).toEqual({ emitterExtents: [2, 1000, 6] });
});

it('places the shape where the engine spawns particles', () => {
  const parent = new GraphNode();
  parent.setLocalScale(10, 10, 10);
  const node = new GraphNode();
  parent.addChild(node);
  node.setLocalPosition(1, 0, 0);
  node.setLocalEulerAngles(0, 0, 90);
  node.setLocalScale(2, 1, 1);
  const at = (shape: 'sphere' | 'box', localSpace: boolean): number[] => {
    const point = emitterMatrix(node, shape, localSpace).transformPoint(new PcVec3(1, 0, 0));
    return [point.x, point.y, point.z].map((n) => Math.round(n * 1000) / 1000);
  };
  expect(at('sphere', false)).toEqual([11, 0, 0]);
  expect(at('box', false)).toEqual([10, 2, 0]);
  expect(at('sphere', true)).toEqual([10, 20, 0]);
});

it('finds the point of an axis under the pointer', () => {
  const t = closestOnLine(
    new PcVec3(0, 0, 0),
    new PcVec3(2, 0, 0),
    new PcVec3(3, 0, 5),
    new PcVec3(0, 0, -1),
  );
  expect(t).toBeCloseTo(1.5);
  const along = new PcVec3(0, 0, 1);
  expect(closestOnLine(new PcVec3(), along, new PcVec3(1, 0, 0), along)).toBeNull();
});
