import { describe, expect, it } from 'vitest';
import { alignTo, defaultOrbit, VIEW_ANGLES } from './camera-math';
import {
  alignedAngle,
  ARMS,
  coneOutline,
  convexHull,
  cubeFaces,
  project,
  viewAxes,
} from './view-gizmo-geometry';

const front = viewAxes(0, 0);

describe('view gizmo geometry', () => {
  it('draws +X to the right, +Y up and +Z at the viewer when looking from the front', () => {
    expect(project(front, [1, 0, 0]).x).toBeCloseTo(1);
    expect(project(front, [1, 0, 0]).depth).toBeCloseTo(0);
    expect(project(front, [0, 1, 0]).y).toBeCloseTo(-1);
    expect(project(front, [0, 0, 1]).depth).toBeCloseTo(1);
  });

  it('has an arm for every angle, each pointing to where its camera is', () => {
    expect(ARMS.map((arm) => arm.angle).sort()).toEqual([...VIEW_ANGLES].sort());
    for (const arm of ARMS) {
      const { yaw, pitch } = alignTo(defaultOrbit(), arm.angle);
      // Looking from that side, the arm points straight at the viewer.
      expect(project(viewAxes(yaw, pitch), arm.direction).depth).toBeCloseTo(1);
    }
  });

  it('tells which fixed angle the view looks along', () => {
    for (const angle of VIEW_ANGLES) {
      const { yaw, pitch } = alignTo(defaultOrbit(), angle);
      expect(alignedAngle(yaw, pitch)).toBe(angle);
      expect(alignedAngle(yaw + 360, pitch)).toBe(angle);
    }
    expect(alignedAngle(35, -25)).toBeNull();
    expect(alignedAngle(5, 0)).toBeNull();
  });

  it('shows the faces of the cube that look at the viewer', () => {
    expect(cubeFaces(front, 10)).toHaveLength(1);
    expect(cubeFaces(viewAxes(35, -25), 10)).toHaveLength(3);
    const [face] = cubeFaces(front, 10);
    expect(face!.facing).toBeCloseTo(1);
    const xs = face!.points.map((p) => p.x).sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(-10);
    expect(xs[3]).toBeCloseTo(10);
  });

  it('outlines a cone seen from the side as its point and its round end', () => {
    const outline = coneOutline(front, [1, 0, 0], { tip: 15, base: 40, radius: 8 });
    const xs = outline.map((p) => p.x);
    const ys = outline.map((p) => p.y);
    expect(Math.min(...xs)).toBeCloseTo(15);
    expect(Math.max(...xs)).toBeCloseTo(40);
    expect(Math.max(...ys)).toBeCloseTo(8);
    expect(Math.min(...ys)).toBeCloseTo(-8);
  });

  it('outlines a cone seen end on as a circle', () => {
    const outline = coneOutline(front, [0, 0, 1], { tip: 15, base: 40, radius: 8 });
    for (const p of outline) expect(Math.hypot(p.x, p.y)).toBeCloseTo(8);
  });

  it('keeps only the outside points of a hull', () => {
    const hull = convexHull([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 0, y: 2 },
    ]);
    expect(hull).toHaveLength(4);
    expect(hull).not.toContainEqual({ x: 1, y: 1 });
  });
});
