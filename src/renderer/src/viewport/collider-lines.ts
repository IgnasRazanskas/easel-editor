import RAPIER from '@dimforge/rapier3d-compat';
import { Mat4, Vec3, type Entity } from 'playcanvas';
import { characterCollider } from '../../../main/projects/template/src/easel/physics-settings.js';
import { colliderDesc } from '../../../main/projects/template/src/easel/physics-shapes.js';
import type { ColliderComponent } from '../core/components/physics';

export type ColliderLines = (entity: Entity, source?: ColliderComponent) => number[];

interface Outline {
  dimensions: unknown[];
  scale: Vec3;
  local: Float32Array;
  transform?: Mat4;
  points: number[];
}

/** Ask Rapier for the edges of a single shape, without stepping a simulation in the editor. */
function edges(entity: Entity, source?: ColliderComponent): Float32Array {
  const shape = colliderDesc(entity, source?.allProperties() ?? characterCollider);
  if (!shape) return new Float32Array();
  const world = new RAPIER.World(Vec3.ZERO);
  try {
    world.createCollider(shape);
    return world.debugRender().vertices.slice();
  } finally {
    world.free();
  }
}

/** Cache the hull and triangle edges through moves and rotations, and the world points between edits. */
export async function createColliderLines(): Promise<ColliderLines> {
  await RAPIER.init();
  const cache = new WeakMap<Entity, Outline>();
  const point = new Vec3();
  const transform = new Mat4();
  return (entity, source) => {
    const dimensions = [
      source?.getProperty('shape'),
      source?.getProperty('size'),
      source?.getProperty('radius'),
      source?.getProperty('height'),
      source?.getProperty('offset'),
      entity.render?.meshInstances,
    ];
    const scale = entity.getScale();
    let outline = cache.get(entity);
    const previous = outline?.dimensions;
    if (
      !outline ||
      !outline.scale.equalsApprox(scale) ||
      dimensions.some((value, i) => value !== previous?.[i])
    ) {
      outline = { dimensions, scale: scale.clone(), local: edges(entity, source), points: [] };
      cache.set(entity, outline);
    }
    const { local, points } = outline;
    const matrix = entity.getWorldTransform();
    if (outline.transform?.equals(matrix)) return points;
    outline.transform = matrix.clone();
    transform.setTRS(entity.getPosition(), entity.getRotation(), Vec3.ONE);
    for (let i = 0; i < local.length; i += 3) {
      point.set(local[i]!, local[i + 1]!, local[i + 2]!);
      transform.transformPoint(point, point);
      points[i] = point.x;
      points[i + 1] = point.y;
      points[i + 2] = point.z;
    }
    return points;
  };
}
