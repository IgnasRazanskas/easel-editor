import type { Vec3 } from '../core/math';
import { forward, right, up, type ViewAngle } from './camera-math';

/** A point in the gizmo, in pixels from its centre: x to the right, y down the screen. */
export interface Point {
  x: number;
  y: number;
}

/** A direction of the world as the gizmo shows it. */
export interface Projected extends Point {
  /** How much it points at the viewer: 1 straight at them, -1 straight away. */
  depth: number;
}

/** The camera's axes in world space, for a view turned by yaw and pitch (degrees). */
export interface ViewAxes {
  right: Vec3;
  up: Vec3;
  forward: Vec3;
}

export const viewAxes = (yaw: number, pitch: number): ViewAxes => ({
  right: right(yaw),
  up: up(yaw, pitch),
  forward: forward(yaw, pitch),
});

/** Where a world-space offset from the gizmo's centre is drawn. The gizmo has no perspective. */
export function project(axes: ViewAxes, v: Readonly<Vec3>): Projected {
  return { x: dot(v, axes.right), y: -dot(v, axes.up), depth: -dot(v, axes.forward) };
}

/** An arm of the gizmo: a cone along a world axis that turns the view to look from that side. */
export interface Arm {
  /** The angle a click on the arm turns the view to. */
  angle: ViewAngle;
  /** The side of the scene the arm points to, which is where the camera goes. */
  direction: Vec3;
  /** Letter drawn beyond the arms of the positive axes. */
  label: 'X' | 'Y' | 'Z' | null;
}

export const ARMS: readonly Arm[] = [
  { angle: 'right', direction: [1, 0, 0], label: 'X' },
  { angle: 'top', direction: [0, 1, 0], label: 'Y' },
  { angle: 'front', direction: [0, 0, 1], label: 'Z' },
  { angle: 'left', direction: [-1, 0, 0], label: null },
  { angle: 'bottom', direction: [0, -1, 0], label: null },
  { angle: 'back', direction: [0, 0, -1], label: null },
];

/** The fixed angle the view looks along, or null when it looks along none of them. */
export function alignedAngle(yaw: number, pitch: number): ViewAngle | null {
  const looking = forward(yaw, pitch);
  // The camera of an angle is on the arm's side, so it looks against the arm.
  return ARMS.find((arm) => dot(looking, arm.direction) < -0.99999)?.angle ?? null;
}

/** Sizes of a cone, in pixels from the centre of the gizmo along its axis. */
export interface ConeSize {
  /** Distance of the point, which faces the centre. */
  tip: number;
  /** Distance of the round end. */
  base: number;
  radius: number;
}

/** The outline of a cone along `direction` as it is drawn, with its point towards the centre. */
export function coneOutline(
  axes: ViewAxes,
  direction: Readonly<Vec3>,
  size: ConeSize,
  segments = 24,
): Point[] {
  const [u, w] = perpendiculars(direction);
  const points: Point[] = [project(axes, scale(direction, size.tip))];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const rim = add(
      scale(direction, size.base),
      add(scale(u, Math.cos(a) * size.radius), scale(w, Math.sin(a) * size.radius)),
    );
    points.push(project(axes, rim));
  }
  return convexHull(points);
}

/** A side of the cube in the middle of the gizmo that faces the viewer. */
export interface CubeFace {
  /** Corners in order around the face. */
  points: Point[];
  /** How much the face looks at the viewer, from 0 (edge on) to 1 (straight at them). */
  facing: number;
}

/** The sides of a cube of half-size `half` around the centre that the viewer can see. */
export function cubeFaces(axes: ViewAxes, half: number): CubeFace[] {
  const faces: CubeFace[] = [];
  for (const { direction } of ARMS) {
    const facing = project(axes, direction).depth;
    if (facing <= 1e-6) continue;
    const [u, w] = perpendiculars(direction);
    const centre = scale(direction, half);
    const corners: [number, number][] = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ];
    faces.push({
      points: corners.map(([a, b]) =>
        project(axes, add(centre, add(scale(u, a * half), scale(w, b * half)))),
      ),
      facing,
    });
  }
  return faces;
}

/** The smallest convex polygon around the points, its corners in order around it. */
export function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const cross = (o: Point, a: Point, b: Point): number =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Point[]): Point[] => {
    const hull: Point[] = [];
    for (const p of list) {
      while (hull.length >= 2 && cross(hull[hull.length - 2]!, hull[hull.length - 1]!, p) <= 0) {
        hull.pop();
      }
      hull.push(p);
    }
    hull.pop();
    return hull;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** Two unit vectors at right angles to a unit vector and to each other. */
function perpendiculars(d: Readonly<Vec3>): [Vec3, Vec3] {
  const other: Vec3 = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = normalize(cross(d, other));
  return [u, cross(d, u)];
}

const dot = (a: Readonly<Vec3>, b: Readonly<Vec3>): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Readonly<Vec3>, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalize = (a: Readonly<Vec3>): Vec3 => scale(a, 1 / Math.hypot(a[0], a[1], a[2]));
