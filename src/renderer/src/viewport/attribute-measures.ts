import RAPIER from '@dimforge/rapier3d-compat';
import { Vec3, type Entity } from 'playcanvas';
import { colliderDesc } from '../../../main/projects/template/src/easel/physics-shapes.js';
import type { AttributeSource } from '../../../shared/scripts';
import { ColliderComponent, RigidbodyComponent } from '../core/components/physics';
import type { GameObject } from '../core/game-object';

/** What an attribute with `@from` should be now. Null without the component, or while its mesh loads. */
export type Measure = (
  object: GameObject,
  entity: Entity,
  source: AttributeSource,
) => number | number[] | null;

/** Tenths of a millimetre, which hides the noise of calculating with scales. */
const DECIMALS = 4;
const round = (n: number): number => Number(n.toFixed(DECIMALS)) || 0;

/** Measures the shapes that the physics of the game makes of colliders, so both always agree. */
export async function createMeasure(): Promise<Measure> {
  await RAPIER.init();
  return (object, entity, source) => {
    const collider = object.getComponent(ColliderComponent);
    if (source === 'rigidbody.mass') {
      const body = object.getComponent(RigidbodyComponent);
      if (!body) return null;
      const mass = body.getProperty('mass');
      if (mass > 0) return round(mass);
      // As in the game: that of the shape, or 1 kg without one.
      if (!collider?.enabled) return 1;
      const shape = colliderDesc(entity, collider.allProperties());
      return shape && round(massOf(shape));
    }
    const shape = collider && colliderDesc(entity, collider.allProperties());
    if (!shape) return null;
    const [low, high] = boundsOf(shape.shape);
    const { x, y, z } = shape.translation;
    const at = [x, y, z];
    return at.map((offset, i) =>
      round(source === 'collider.size' ? high[i]! - low[i]! : offset + (low[i]! + high[i]!) / 2),
    );
  };
}

/** The lowest and the highest corner of the box around a shape, seen from its offset. */
function boundsOf(shape: RAPIER.Shape): [number[], number[]] {
  const around = (x: number, y: number, z: number): [number[], number[]] => [
    [-x, -y, -z],
    [x, y, z],
  ];
  if (shape instanceof RAPIER.Cuboid) {
    const { x, y, z } = shape.halfExtents;
    return around(x, y, z);
  }
  if (shape instanceof RAPIER.Ball) return around(shape.radius, shape.radius, shape.radius);
  if (shape instanceof RAPIER.Capsule)
    return around(shape.radius, shape.halfHeight + shape.radius, shape.radius);
  if (shape instanceof RAPIER.Cylinder || shape instanceof RAPIER.Cone)
    return around(shape.radius, shape.halfHeight, shape.radius);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  const { vertices } = shape as RAPIER.ConvexPolyhedron | RAPIER.TriMesh;
  vertices.forEach((value, i) => {
    low[i % 3] = Math.min(low[i % 3]!, value);
    high[i % 3] = Math.max(high[i % 3]!, value);
  });
  return [low, high];
}

function massOf(shape: RAPIER.ColliderDesc): number {
  const world = new RAPIER.World(Vec3.ZERO);
  try {
    return world.createCollider(shape).mass();
  } finally {
    world.free();
  }
}
