import type { Vec3 } from '../core/math';
import { cross, dot, sub, type ScreenPoint } from './vertex-snap';

type Axis = 0 | 1 | 2;
const AXES: readonly Axis[] = [0, 1, 2];

/**
 * Which way a drag may move the selection: anywhere, in a plane (the squares of the Move gizmo) or
 * along a line (its arrows). Directions are in world space and have unit length.
 */
export type Constraint =
  | { kind: 'free' }
  | { kind: 'plane'; normal: Readonly<Vec3> }
  | { kind: 'line'; direction: Readonly<Vec3> };

/** What finding a point on an edge needs of the view. */
export interface EdgeView {
  /** The nearest depth that is seen, above 0. */
  readonly near: number;
  readonly isOrthographic: boolean;
  project(position: Readonly<Vec3>): ScreenPoint;
}

/** The part of a move that the constraint allows. */
export function constrain(offset: Readonly<Vec3>, constraint: Constraint): Vec3 {
  switch (constraint.kind) {
    case 'free':
      return [...offset];
    case 'plane':
      return add(offset, constraint.normal, -dot(offset, constraint.normal));
    case 'line':
      return add([0, 0, 0], constraint.direction, dot(offset, constraint.direction));
  }
}

/** Where `to` goes when the move from `from` is rounded to whole steps along each world axis. */
export function snapToSteps(from: Readonly<Vec3>, to: Readonly<Vec3>, step: number): Vec3 {
  const round = (axis: Axis): number =>
    from[axis] + Math.round((to[axis] - from[axis]) / step) * step;
  return [round(0), round(1), round(2)];
}

/** The point of the world grid nearest to `point`. */
export function snapToGrid(point: Readonly<Vec3>, size: number): Vec3 {
  const round = (axis: Axis): number => Math.round(point[axis] / size) * size;
  return [round(0), round(1), round(2)];
}

/**
 * The move nearest to `offset` that puts a point on the lines of the world grid, within the
 * constraint. Along a line or in a plane that is not along the world axes, only as many
 * coordinates can be on the grid as there are ways to go; those are the ones that change the most.
 * @param starts The point, where it is before the move. With several, each axis takes the one that
 *   is nearest to the grid: with two opposite corners of a box, the nearer side goes on the grid.
 */
export function gridOffset(
  offset: Readonly<Vec3>,
  constraint: Constraint,
  starts: readonly Readonly<Vec3>[],
  size: number,
): Vec3 {
  const along = (axis: Axis): number => {
    let best = offset[axis];
    let change = Infinity;
    for (const start of starts) {
      const move = Math.round((start[axis] + offset[axis]) / size) * size - start[axis];
      if (Math.abs(move - offset[axis]) >= change) continue;
      best = move;
      change = Math.abs(move - offset[axis]);
    }
    return best;
  };
  switch (constraint.kind) {
    case 'free':
      return [along(0), along(1), along(2)];
    case 'line': {
      const { direction } = constraint;
      const axis = mainAxis(direction);
      return add([0, 0, 0], direction, along(axis) / direction[axis]);
    }
    case 'plane': {
      const { normal } = constraint;
      const axis = mainAxis(normal);
      const move: Vec3 = [along(0), along(1), along(2)];
      // The move has to stay in the plane, which leaves no choice for the axis across it.
      move[axis] = 0;
      move[axis] = -dot(move, normal) / normal[axis];
      return move;
    }
  }
}

/** The axis that a direction goes along the most. */
function mainAxis(direction: Readonly<Vec3>): Axis {
  return AXES.reduce((a, b) => (Math.abs(direction[b]) > Math.abs(direction[a]) ? b : a));
}

/** The lowest and highest corner of the box around some points, three numbers for each. */
export function boundsOf(points: ArrayLike<number>): [Vec3, Vec3] {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i++) {
    const axis = (i % 3) as Axis;
    min[axis] = Math.min(min[axis], points[i]!);
    max[axis] = Math.max(max[axis], points[i]!);
  }
  return [min, max];
}

/** The point halfway between two others. */
export function middle(a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
}

/** The point of a list, with three numbers for each, that is nearest to `to`. */
export function closestPoint(points: ArrayLike<number>, to: Readonly<Vec3>): Vec3 {
  let best = 0;
  let nearest = Infinity;
  for (let i = 0; i + 2 < points.length; i += 3) {
    const x = points[i]! - to[0];
    const y = points[i + 1]! - to[1];
    const z = points[i + 2]! - to[2];
    const distance = x * x + y * y + z * z;
    if (distance >= nearest) continue;
    nearest = distance;
    best = i;
  }
  return [points[best]!, points[best + 1]!, points[best + 2]!];
}

/**
 * The shortest way from any of the points, three numbers for each, straight across to the edge
 * from `a` to `b`: the point it starts from and where it meets the edge at a right angle. Null if
 * the edge ends before that for all of them.
 */
export function perpendicularTo(
  points: ArrayLike<number>,
  a: Readonly<Vec3>,
  b: Readonly<Vec3>,
): { from: Vec3; foot: Vec3 } | null {
  const edge = sub(b, a);
  const lengthSquared = dot(edge, edge);
  if (lengthSquared === 0) return null;
  let best: { from: Vec3; foot: Vec3 } | null = null;
  let nearest = Infinity;
  for (let i = 0; i + 2 < points.length; i += 3) {
    const from: Vec3 = [points[i]!, points[i + 1]!, points[i + 2]!];
    const along = dot(sub(from, a), edge) / lengthSquared;
    if (along < -1e-5 || along > 1 + 1e-5) continue;
    const foot = add(a, edge, along);
    const across = sub(foot, from);
    const distance = dot(across, across);
    if (distance >= nearest) continue;
    nearest = distance;
    best = { from, foot };
  }
  return best;
}

/**
 * The point of the edge from `a` to `b` that is seen nearest to (x, y), with its distance from
 * there in pixels. Null if all of the edge is behind the camera.
 */
export function nearestOnEdge(
  view: EdgeView,
  a: Readonly<Vec3>,
  b: Readonly<Vec3>,
  x: number,
  y: number,
): { position: Vec3; pixels: number; depth: number } | null {
  let from = a;
  let to = b;
  let start = view.project(from);
  let end = view.project(to);
  const { near } = view;
  if (start.depth <= near && end.depth <= near) return null;
  // What is behind the camera would be seen mirrored, so the edge is cut where it comes into view.
  if (start.depth <= near || end.depth <= near) {
    const cut = (near * 1.001 - start.depth) / (end.depth - start.depth);
    const point = add(from, sub(to, from), cut);
    if (start.depth <= near) {
      from = point;
      start = view.project(from);
    } else {
      to = point;
      end = view.project(to);
    }
  }
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const seen =
    lengthSquared > 0
      ? Math.min(1, Math.max(0, ((x - start.x) * dx + (y - start.y) * dy) / lengthSquared))
      : 0;
  // In perspective the far part of the edge looks shorter, so halfway on screen is not halfway.
  const along = view.isOrthographic
    ? seen
    : (seen * start.depth) / ((1 - seen) * end.depth + seen * start.depth);
  return {
    position: add(from, sub(to, from), along),
    pixels: Math.hypot(start.x + dx * seen - x, start.y + dy * seen - y),
    depth: start.depth + (end.depth - start.depth) * along,
  };
}

/** The unit normal of a triangle, on the side that is seen looking along `dir`. */
export function normalTowards(
  dir: Readonly<Vec3>,
  a: Readonly<Vec3>,
  b: Readonly<Vec3>,
  c: Readonly<Vec3>,
): Vec3 {
  const normal = cross(sub(b, a), sub(c, a));
  const length = Math.hypot(...normal) || 1;
  return add([0, 0, 0], normal, (dot(normal, dir) > 0 ? -1 : 1) / length);
}

/** `point` moved by `direction` times `amount`. */
export function add(point: Readonly<Vec3>, direction: Readonly<Vec3>, amount = 1): Vec3 {
  return [
    point[0] + direction[0] * amount,
    point[1] + direction[1] * amount,
    point[2] + direction[2] * amount,
  ];
}
