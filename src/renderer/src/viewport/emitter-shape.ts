/**
 * The shape a particle system emits from: its outline, its handles and how dragging one resizes
 * it. Points are in the shape's own space, centred on zero, which {@link emitterMatrix} places in
 * the world.
 */
import { Mat4, Quat, Vec3 as PcVec3, type GraphNode } from 'playcanvas';
import { particleRanges } from '../core/components/particle-system';
import type { Vec3 } from '../core/math';

export interface EmitterShape {
  shape: 'sphere' | 'box';
  radius: number;
  /** Widths of the box. */
  extents: Readonly<Vec3>;
}

/** A square on the shape that changes its size: at one end of one of its axes. */
export interface EmitterHandle {
  axis: 0 | 1 | 2;
  sign: 1 | -1;
}

export const EMITTER_HANDLES: readonly EmitterHandle[] = ([0, 1, 2] as const).flatMap((axis) => [
  { axis, sign: 1 },
  { axis, sign: -1 },
]);

const CIRCLE_SEGMENTS = 48;
/** As large as a width of the box can be, like in the component. */
const MAX_EXTENT = 1000;

/** The outline as pairs of points: three circles for a sphere, the twelve edges for a box. */
export function emitterLines({ shape, radius, extents }: EmitterShape): Vec3[] {
  const points: Vec3[] = [];
  if (shape === 'sphere') {
    for (const [u, v] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ] as const) {
      const at = (step: number): Vec3 => {
        const angle = (step / CIRCLE_SEGMENTS) * Math.PI * 2;
        const point: Vec3 = [0, 0, 0];
        point[u] = Math.cos(angle) * radius;
        point[v] = Math.sin(angle) * radius;
        return point;
      };
      for (let step = 0; step < CIRCLE_SEGMENTS; step++) points.push(at(step), at(step + 1));
    }
    return points;
  }
  const corner = (bits: number): Vec3 => [
    (bits & 1 ? extents[0] : -extents[0]) / 2,
    (bits & 2 ? extents[1] : -extents[1]) / 2,
    (bits & 4 ? extents[2] : -extents[2]) / 2,
  ];
  for (let bits = 0; bits < 8; bits++) {
    for (const axis of [1, 2, 4]) {
      if (!(bits & axis)) points.push(corner(bits), corner(bits | axis));
    }
  }
  return points;
}

export function handlePoint(shape: EmitterShape, { axis, sign }: EmitterHandle): Vec3 {
  const point: Vec3 = [0, 0, 0];
  point[axis] = sign * (shape.shape === 'sphere' ? shape.radius : shape.extents[axis] / 2);
  return point;
}

/**
 * The fields of the particle system after a handle moved by `distance` outwards, from where the
 * shape was at the start of the drag. The box keeps its centre, so its width changes by twice that.
 * @param step Round the new size to whole steps of this, or 0 to not snap.
 */
export function resizeEmitter(
  start: EmitterShape,
  { axis }: EmitterHandle,
  distance: number,
  step = 0,
): { emitterRadius: number } | { emitterExtents: Vec3 } {
  const fit = (size: number, max: number): number => {
    const snapped = step > 0 ? Math.round(size / step) * step : size;
    // Without rounding, the file would get long fractions.
    return Math.min(max, Math.max(0, Math.round(snapped * 1000) / 1000));
  };
  if (start.shape === 'sphere') {
    return { emitterRadius: fit(start.radius + distance, particleRanges.emitterRadius.max) };
  }
  const extents: Vec3 = [...start.extents];
  extents[axis] = fit(extents[axis] + distance * 2, MAX_EXTENT);
  return { emitterExtents: extents };
}

/**
 * Where the shape is in the world, as the engine spawns the particles: a sphere in world space
 * ignores the rotation and scale of the object, and a box takes its own scale but not that of its
 * parents. In local space the particles are moved by the object's whole transform, which a box
 * therefore takes its rotation and scale from twice.
 */
export function emitterMatrix(node: GraphNode, shape: 'sphere' | 'box', localSpace: boolean): Mat4 {
  const own =
    shape === 'sphere'
      ? new Mat4()
      : new Mat4().setTRS(PcVec3.ZERO, node.getRotation(), node.getLocalScale());
  if (localSpace) return new Mat4().mul2(node.getWorldTransform(), own);
  return new Mat4().mul2(new Mat4().setTRS(node.getPosition(), Quat.IDENTITY, PcVec3.ONE), own);
}

/**
 * How far along a line the point is that is closest to a ray, in lengths of `direction`, or null
 * if the line runs along the ray.
 */
export function closestOnLine(
  origin: PcVec3,
  direction: PcVec3,
  rayOrigin: PcVec3,
  rayDirection: PcVec3,
): number | null {
  const offset = new PcVec3().sub2(origin, rayOrigin);
  const a = direction.dot(direction);
  const b = direction.dot(rayDirection);
  const c = rayDirection.dot(rayDirection);
  const determinant = a * c - b * b;
  if (determinant <= 1e-6 * a * c) return null;
  return (b * rayDirection.dot(offset) - c * direction.dot(offset)) / determinant;
}
