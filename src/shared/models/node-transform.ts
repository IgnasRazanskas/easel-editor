import type { GltfNode } from './gltf';

type Vec3 = [number, number, number];

/** A transform as it is in scene files, with the rotation as Euler angles in degrees. */
export interface NodeTransform {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export function transformOfNode(node: GltfNode): NodeTransform {
  if (node.matrix?.length === 16) return transformOfMatrix(node.matrix);
  return {
    position: toVec3(node.translation, 0),
    rotation: toEuler(node.rotation ?? []),
    scale: toVec3(node.scale, 1),
  };
}

/** @param m Columns first, like in glTF. */
function transformOfMatrix(m: readonly number[]): NodeTransform {
  const at = (column: number, row: number): number => m[column * 4 + row] ?? 0;
  const lengths = [0, 1, 2].map((c) => Math.hypot(at(c, 0), at(c, 1), at(c, 2)));
  const determinant =
    at(0, 0) * (at(1, 1) * at(2, 2) - at(1, 2) * at(2, 1)) -
    at(1, 0) * (at(0, 1) * at(2, 2) - at(0, 2) * at(2, 1)) +
    at(2, 0) * (at(0, 1) * at(1, 2) - at(0, 2) * at(1, 1));
  // A mirrored object has one negative scale. The engine puts it on X too.
  if (determinant < 0) lengths[0] = -(lengths[0] ?? 1);
  const r = (column: number, row: number): number => at(column, row) / (lengths[column] || 1);
  return {
    position: toVec3([at(3, 0), at(3, 1), at(3, 2)], 0),
    rotation: toEuler(quaternionOf(r)),
    scale: toVec3(lengths, 1),
  };
}

/** @param r The columns and rows of a rotation matrix. */
function quaternionOf(r: (column: number, row: number) => number): number[] {
  const trace = r(0, 0) + r(1, 1) + r(2, 2);
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    return [(r(1, 2) - r(2, 1)) / s, (r(2, 0) - r(0, 2)) / s, (r(0, 1) - r(1, 0)) / s, s / 4];
  }
  if (r(0, 0) > r(1, 1) && r(0, 0) > r(2, 2)) {
    const s = 2 * Math.sqrt(1 + r(0, 0) - r(1, 1) - r(2, 2));
    return [s / 4, (r(0, 1) + r(1, 0)) / s, (r(2, 0) + r(0, 2)) / s, (r(1, 2) - r(2, 1)) / s];
  }
  if (r(1, 1) > r(2, 2)) {
    const s = 2 * Math.sqrt(1 + r(1, 1) - r(0, 0) - r(2, 2));
    return [(r(0, 1) + r(1, 0)) / s, s / 4, (r(1, 2) + r(2, 1)) / s, (r(2, 0) - r(0, 2)) / s];
  }
  const s = 2 * Math.sqrt(1 + r(2, 2) - r(0, 0) - r(1, 1));
  return [(r(2, 0) + r(0, 2)) / s, (r(1, 2) + r(2, 1)) / s, s / 4, (r(0, 1) - r(1, 0)) / s];
}

/** From a quaternion to the Euler angles that the engine turns back into the same rotation. */
function toEuler([x = 0, y = 0, z = 0, w = 1]: readonly number[]): Vec3 {
  const sine = 2 * (w * y - x * z);
  if (Math.abs(sine) >= 0.99999) {
    return toVec3([toDegrees(2 * Math.atan2(x, w)), Math.sign(sine) * 90, 0], 0);
  }
  return toVec3(
    [
      toDegrees(Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y))),
      toDegrees(Math.asin(sine)),
      toDegrees(Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))),
    ],
    0,
  );
}

const toDegrees = (radians: number): number => (radians * 180) / Math.PI;

/** Models have 32-bit numbers, so more digits than these are only noise. */
function toVec3(values: readonly number[] | undefined, fallback: number): Vec3 {
  const round = (i: number): number => {
    const value = values?.[i] ?? fallback;
    return Math.abs(value) < 1e-6 ? 0 : Number(value.toPrecision(7));
  };
  return [round(0), round(1), round(2)];
}
