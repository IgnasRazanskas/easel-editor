import { Quat, Vec3 as PcVec3 } from 'playcanvas';
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../core/math';
import {
  alignTo,
  cameraPosition,
  defaultOrbit,
  facing,
  forward,
  frame,
  intersectGround,
  look,
  orbit,
  pan,
  right,
  unitsPerPixel,
  up,
  VIEW_ANGLES,
  wrapDegrees,
  zoom,
  zoomAt,
} from './camera-math';

function expectClose(actual: Readonly<Vec3>, expected: Readonly<Vec3>): void {
  actual.forEach((n, i) => expect(n).toBeCloseTo(expected[i] ?? NaN, 6));
}

/** What PlayCanvas does with a camera entity rotated by setEulerAngles(pitch, yaw, 0). */
function engineAxis(yaw: number, pitch: number, axis: Vec3): Vec3 {
  const v = new Quat()
    .setFromEulerAngles(pitch, yaw, 0)
    .transformVector(new PcVec3(axis[0], axis[1], axis[2]));
  return [v.x, v.y, v.z];
}

describe('camera math', () => {
  it.each([
    [0, 0],
    [35, -25],
    [-120, 60],
  ])('matches the engine camera axes at yaw %d pitch %d', (yaw, pitch) => {
    expectClose(forward(yaw, pitch), engineAxis(yaw, pitch, [0, 0, -1]));
    expectClose(right(yaw), engineAxis(yaw, pitch, [1, 0, 0]));
    expectClose(up(yaw, pitch), engineAxis(yaw, pitch, [0, 1, 0]));
  });

  it('places the camera behind the pivot at the given distance', () => {
    const s = { pivot: [1, 2, 3] as Vec3, yaw: 0, pitch: 0, distance: 5 };
    expectClose(cameraPosition(s), [1, 2, 8]);
  });

  it('orbits around a fixed pivot and clamps pitch', () => {
    const s = orbit(defaultOrbit(), 10, -200);
    expect(s.pivot).toEqual([0, 0, 0]);
    expect(s.pitch).toBeGreaterThan(-90);
  });

  it('turns in place when looking around', () => {
    const s = defaultOrbit();
    const turned = look(s, 30, 10);
    expectClose(cameraPosition(turned), cameraPosition(s));
    expect(turned.pivot).not.toEqual(s.pivot);
  });

  it('pans parallel to the view and keeps the distance', () => {
    const s = { pivot: [0, 0, 0] as Vec3, yaw: 0, pitch: 0, distance: 10 };
    const panned = pan(s, 100, 0, 0.02);
    expect(panned.pivot[0]).toBeLessThan(0);
    expect(panned.pivot[1]).toBeCloseTo(0);
    expect(panned.pivot[2]).toBeCloseTo(0);
    expect(panned.distance).toBe(10);
  });

  it('clamps zoom', () => {
    expect(zoom(defaultOrbit(), 0).distance).toBeGreaterThan(0);
    expect(zoom(defaultOrbit(), 1e9).distance).toBeLessThanOrEqual(5000);
  });

  it('keeps what is at the mouse where it is while zooming', () => {
    const s = { pivot: [1, 2, 0] as Vec3, yaw: 0, pitch: 0, distance: 10 };
    const [x, y] = [120, -40];
    const at = (state: typeof s): Vec3 => {
      const size = unitsPerPixel(state.distance, 500, 60);
      return [state.pivot[0] + x * size, state.pivot[1] - y * size, 0];
    };
    const zoomed = zoomAt(s, 0.5, x, y, unitsPerPixel(10, 500, 60));
    expect(zoomed.distance).toBe(5);
    expectClose(at(zoomed), at(s));
  });

  it('faces a rectangle so that all of it is in view', () => {
    const seen = (aspect: number): [number, number] => {
      const { distance } = facing([0, 0, 0], 16, 9, aspect, 90);
      const height = 2 * distance * Math.tan(Math.PI / 4);
      return [height * aspect, height];
    };
    expect(seen(2)[1]).toBeCloseTo(9 * 1.15);
    expect(seen(1)[0]).toBeCloseTo(16 * 1.15);
  });

  it('frames a sphere at its centre', () => {
    const s = frame(defaultOrbit(), [5, 0, 5], 1, 60);
    expect(s.pivot).toEqual([5, 0, 5]);
    expect(s.distance).toBeCloseTo(2.2);
  });

  it('intersects the ground plane', () => {
    expectClose(intersectGround([0, 10, 0], [0, -1, 1])!, [0, 0, 10]);
    expect(intersectGround([0, 10, 0], [1, 0, 0])).toBeNull();
    expect(intersectGround([0, 10, 0], [0, 1, 0])).toBeNull();
  });
});

describe('fixed view angles', () => {
  const start = { pivot: [1, 2, 3] as Vec3, yaw: 35, pitch: -25, distance: 7 };

  it.each([
    ['top', [0, -1, 0], [0, 0, -1]],
    ['bottom', [0, 1, 0], [0, 0, 1]],
    ['front', [0, 0, -1], [0, 1, 0]],
    ['back', [0, 0, 1], [0, 1, 0]],
    ['right', [-1, 0, 0], [0, 1, 0]],
    ['left', [1, 0, 0], [0, 1, 0]],
  ] as const)('%s looks along %j with %j up the screen', (angle, direction, screenUp) => {
    const view = alignTo(start, angle);
    expectClose(forward(view.yaw, view.pitch), direction);
    expectClose(up(view.yaw, view.pitch), screenUp);
  });

  it('turns the shorter way round', () => {
    expect(wrapDegrees(0)).toBe(0);
    expect(wrapDegrees(-35)).toBe(-35);
    expect(wrapDegrees(270)).toBe(-90);
    expect(wrapDegrees(-270)).toBe(90);
    expect(wrapDegrees(395)).toBe(35);
  });

  it('keeps the pivot and the distance for every angle', () => {
    for (const angle of VIEW_ANGLES) {
      const view = alignTo(start, angle);
      expect(view.pivot).toEqual([1, 2, 3]);
      expect(view.distance).toBe(7);
    }
  });
});
