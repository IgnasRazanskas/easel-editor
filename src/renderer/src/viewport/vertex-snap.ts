import type { Vec3 } from '../core/math';

/** A point of the scene as seen in the scene view. */
export interface ScreenPoint {
  /** CSS pixels from the top left of the view. */
  x: number;
  y: number;
  /** Distance in front of the viewing camera; 0 or less is behind it. */
  depth: number;
}

/**
 * How near the pointer, in CSS pixels, a vertex can be taken when the pointer is not over a mesh,
 * so the corners and edges of a mesh can be taken from just outside it.
 */
export const VERTEX_PICK_RADIUS = 24;

/** How many vertices around the pointer are marked at most. */
export const MAX_VERTEX_MARKERS = 12;

/** How far from the pointer, in CSS pixels, vertices of the mesh under it are marked. */
export const VERTEX_MARKER_RADIUS = 90;

const EPSILON = 1e-9;

/**
 * Distance along a ray to where it goes through a triangle, or null if it misses. Both sides of the
 * triangle count, so the back of a plane can be hit too.
 * @param dir The direction of the ray; with unit length the result is in world units.
 */
export function rayTriangle(
  origin: Readonly<Vec3>,
  dir: Readonly<Vec3>,
  a: Readonly<Vec3>,
  b: Readonly<Vec3>,
  c: Readonly<Vec3>,
): number | null {
  // Möller–Trumbore.
  const e1 = sub(b, a);
  const e2 = sub(c, a);
  const p = cross(dir, e2);
  const det = dot(e1, p);
  if (Math.abs(det) < EPSILON) return null; // parallel to the triangle
  const inv = 1 / det;
  const s = sub(origin, a);
  const u = dot(s, p) * inv;
  if (u < 0 || u > 1) return null;
  const q = cross(s, e1);
  const v = dot(dir, q) * inv;
  if (v < 0 || u + v > 1) return null;
  const t = dot(e2, q) * inv;
  return t >= 0 ? t : null;
}

/** Where a ray goes through a mesh. */
export interface RayHit {
  /** Along the ray; in world units if its direction has unit length. */
  distance: number;
  /** The index of the triangle. */
  triangle: number;
}

/**
 * Every triangle of a mesh that a ray goes through, the nearest first.
 * @param positions World positions, three numbers for each vertex.
 * @param indices Three vertex indices for each triangle; null if every three vertices make one.
 */
export function rayMesh(
  origin: Readonly<Vec3>,
  dir: Readonly<Vec3>,
  positions: ArrayLike<number>,
  indices: ArrayLike<number> | null,
): RayHit[] {
  const count = indices ? indices.length : positions.length / 3;
  const vertex = (i: number): Vec3 => {
    const n = (indices ? indices[i]! : i) * 3;
    return [positions[n]!, positions[n + 1]!, positions[n + 2]!];
  };
  const hits: RayHit[] = [];
  for (let i = 0; i + 2 < count; i += 3) {
    const distance = rayTriangle(origin, dir, vertex(i), vertex(i + 1), vertex(i + 2));
    if (distance !== null) hits.push({ distance, triangle: i / 3 });
  }
  return hits.sort((a, b) => a.distance - b.distance);
}

/**
 * Moves positions from a mesh's own space into the world.
 * @param matrix A 4×4 matrix in columns, like the `data` of a PlayCanvas `Mat4`.
 */
export function transformPositions(
  positions: ArrayLike<number>,
  matrix: ArrayLike<number>,
): Float32Array {
  const m = Array.from({ length: 16 }, (_, i) => matrix[i] ?? 0);
  const out = new Float32Array(positions.length - (positions.length % 3));
  for (let i = 0; i < out.length; i += 3) {
    const x = positions[i]!;
    const y = positions[i + 1]!;
    const z = positions[i + 2]!;
    out[i] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
    out[i + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
    out[i + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
  }
  return out;
}

/** The distinct vertices of a list of positions: meshes repeat a corner for each face it is on. */
export function distinctVertices(positions: ArrayLike<number>): Vec3[] {
  const seen = new Set<string>();
  const vertices: Vec3[] = [];
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const vertex: Vec3 = [positions[i]!, positions[i + 1]!, positions[i + 2]!];
    const key = vertex.map((n) => n.toFixed(5)).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    vertices.push(vertex);
  }
  return vertices;
}

/**
 * The indices of the points in front of the camera that are at most `maxDistance` from (x, y),
 * nearest first.
 */
export function nearestOnScreen(
  points: readonly ScreenPoint[],
  x: number,
  y: number,
  maxDistance = Infinity,
): number[] {
  const found: { index: number; distance: number }[] = [];
  points.forEach((point, index) => {
    if (point.depth <= 0) return;
    const distance = Math.hypot(point.x - x, point.y - y);
    if (distance <= maxDistance) found.push({ index, distance });
  });
  return found.sort((a, b) => a.distance - b.distance).map((f) => f.index);
}

export function sub(a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function dot(a: Readonly<Vec3>, b: Readonly<Vec3>): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
