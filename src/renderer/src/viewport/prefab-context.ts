import { Mat4, Quat, Vec3 as PcVec3 } from 'playcanvas';
import type { GameObject } from '../core/game-object';
import type { Vec3 } from '../core/math';
import { decompose, worldMatrix } from '../core/world-transform';

/**
 * Where to put the scene around a prefab that was opened from one of its instances, as a local
 * transform of the entity the scene is drawn under.
 *
 * The prefab is drawn as it is in its own file, with its root at the origin. The scene is moved
 * so that the instance is there instead, turned as the instance is. The prefab's root may be
 * turned by itself, which the instance does not follow, so that is taken off first.
 */
export function placementAround(
  instance: GameObject,
  root: GameObject,
): { position: Vec3; rotation: Vec3; scale: Vec3 } {
  const parent = instance.parent ? worldMatrix(instance.parent) : new Mat4();
  const [x, y, z] = instance.transform.position;
  const turn = new Quat().setFromEulerAngles(...instance.transform.rotation);
  const own = new Quat().setFromEulerAngles(...root.transform.rotation).invert();
  const place = new Mat4().setTRS(new PcVec3(x, y, z), new Quat().mul2(turn, own), PcVec3.ONE);
  return decompose(new Mat4().mul2(parent, place).invert());
}
