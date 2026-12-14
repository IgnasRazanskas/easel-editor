import { Mat4, Quat, Vec3 as PcVec3 } from 'playcanvas';
import type { GameObject } from './game-object';
import type { Vec3 } from './math';

const toPc = (v: Readonly<Vec3>): PcVec3 => new PcVec3(v[0], v[1], v[2]);
const fromPc = (v: PcVec3): Vec3 => [v.x, v.y, v.z];

export function localMatrix(object: GameObject): Mat4 {
  const t = object.transform;
  const rotation = new Quat().setFromEulerAngles(t.rotation[0], t.rotation[1], t.rotation[2]);
  return new Mat4().setTRS(toPc(t.position), rotation, toPc(t.scale));
}

/** The object's transform in scene space, combining all its parents. */
export function worldMatrix(object: GameObject): Mat4 {
  const local = localMatrix(object);
  return object.parent ? new Mat4().mul2(worldMatrix(object.parent), local) : local;
}

export function worldPosition(object: GameObject): Vec3 {
  return fromPc(worldMatrix(object).getTranslation());
}

/** Splits a matrix into the position, Euler rotation (degrees) and scale a Transform stores. */
export function decompose(matrix: Mat4): { position: Vec3; rotation: Vec3; scale: Vec3 } {
  return {
    position: fromPc(matrix.getTranslation()),
    rotation: fromPc(matrix.getEulerAngles()).map(cleanZero) as Vec3,
    scale: fromPc(matrix.getScale()),
  };
}

/** Converts a scene-space matrix into a local transform under `parent` (null for the root). */
export function worldToLocal(
  world: Mat4,
  parent: GameObject | null,
): { position: Vec3; rotation: Vec3; scale: Vec3 } {
  if (!parent) return decompose(world);
  const inverseParent = worldMatrix(parent).clone().invert();
  return decompose(new Mat4().mul2(inverseParent, world));
}

/** Converts a scene-space point into the local space of `parent` (null for the root). */
export function worldPointToLocal(point: Readonly<Vec3>, parent: GameObject | null): Vec3 {
  if (!parent) return [...point];
  const inverseParent = worldMatrix(parent).clone().invert();
  return fromPc(inverseParent.transformPoint(toPc(point)));
}

function cleanZero(n: number): number {
  // Avoid -0 and float noise like 1e-15 showing up in the inspector.
  return Math.abs(n) < 1e-9 ? 0 : n;
}
