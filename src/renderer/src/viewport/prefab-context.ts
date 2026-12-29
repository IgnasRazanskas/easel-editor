import { Mat4, Quat, Vec3 as PcVec3 } from 'playcanvas';
import type { GameObject } from '../core/game-object';
import type { Vec3 } from '../core/math';
import { decompose, worldMatrix } from '../core/world-transform';

/** Where an instance and the root of its prefab are drawn, with the part that their anchors have in it. */
export interface UiPlaces {
  /** The world transform of what the instance is in. */
  parent: Mat4;
  /** The instance in there. */
  instance: Vec3;
  /** The root of the prefab, in the world. */
  root: Vec3;
}

/**
 * Where to put the scene around a prefab that was opened from one of its instances, as a local
 * transform of the entity the scene is drawn under.
 *
 * The prefab is drawn as it is in its own file, with its root at the origin. The scene is moved
 * so that the instance is there instead, turned as the instance is. The prefab's root may be
 * turned by itself, which the instance does not follow, so that is taken off first.
 * @param ui Where the two are if they are UI, which is not only what their Transforms say.
 */
export function placementAround(
  instance: GameObject,
  root: GameObject,
  ui?: UiPlaces,
): { position: Vec3; rotation: Vec3; scale: Vec3 } {
  const parent = ui?.parent ?? (instance.parent ? worldMatrix(instance.parent) : new Mat4());
  const [x, y, z] = ui?.instance ?? instance.transform.position;
  const turn = new Quat().setFromEulerAngles(...instance.transform.rotation);
  const own = new Quat().setFromEulerAngles(...root.transform.rotation).invert();
  const place = new Mat4().setTRS(new PcVec3(x, y, z), new Quat().mul2(turn, own), PcVec3.ONE);
  const placement = new Mat4().mul2(parent, place).invert();
  const [toX, toY, toZ] = ui?.root ?? [0, 0, 0];
  return decompose(new Mat4().setTranslate(toX, toY, toZ).mul(placement));
}
