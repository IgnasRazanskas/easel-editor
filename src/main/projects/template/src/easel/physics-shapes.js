import RAPIER from '@dimforge/rapier3d-compat';
import { PRIMITIVE_TRIANGLES, Vec3 } from 'playcanvas';
import { colliderSettings } from './physics-settings.js';

// Rapier can wrap a flat triangle, but creating a collider from just a line throws.
function hasArea(points) {
  if (points.length < 9) return false;
  const origin = new Vec3(points[0], points[1], points[2]);
  const edge = new Vec3();
  const delta = new Vec3();
  for (let i = 3; i < points.length; i += 3) {
    delta.set(points[i], points[i + 1], points[i + 2]).sub(origin);
    if (!edge.lengthSq()) edge.copy(delta);
    else if (delta.cross(edge, delta).lengthSq()) return true;
  }
  return false;
}

// Each material slot has its own vertices and may have its own index buffer.
function meshShape(entity, hull) {
  const vertices = [];
  const indices = [];
  const { x, y, z } = entity.getScale();
  for (const { mesh } of entity.render?.meshInstances ?? []) {
    const primitive = mesh.primitive[0];
    if (primitive.type !== PRIMITIVE_TRIANGLES) continue;
    const base = vertices.length / 3;
    const positions = [];
    mesh.getPositions(positions);
    for (let i = 0; i < positions.length; i += 3) {
      vertices.push(positions[i] * x, positions[i + 1] * y, positions[i + 2] * z);
    }
    if (hull) continue;
    const faces = [];
    if (primitive.indexed) mesh.getIndices(faces);
    for (let i = primitive.base; i < primitive.base + primitive.count; i++) {
      indices.push(base + (primitive.indexed ? faces[i] : i));
    }
  }
  const points = new Float32Array(vertices);
  if (hull) return hasArea(points) ? RAPIER.ColliderDesc.convexHull(points) : null;
  if (!indices.length || indices.length % 3) return null;
  return RAPIER.ColliderDesc.trimesh(points, new Uint32Array(indices));
}

function shapeDesc(entity, { shape, radius, height, size }) {
  const { x, y, z } = entity.getScale();
  if (!x || !y || !z) return null;
  const desc = RAPIER.ColliderDesc;
  const r = radius * Math.max(x, z);
  const half = (height * y) / 2;
  switch (shape) {
    case 'box':
      return desc.cuboid((size[0] * x) / 2, (size[1] * y) / 2, (size[2] * z) / 2);
    case 'sphere':
      return desc.ball(radius * Math.max(x, y, z));
    case 'capsule':
      return desc.capsule(Math.max(0, half - r), r);
    case 'cylinder':
      return desc.cylinder(half, r);
    case 'cone':
      return desc.cone(half, r);
    case 'convex-hull':
    case 'triangle-mesh':
      return meshShape(entity, shape === 'convex-hull');
  }
}

/** Shared with the Scene view. Rapier takes world dimensions and a body-local offset. */
export function colliderDesc(entity, data) {
  const settings = colliderSettings(data);
  const desc = shapeDesc(entity, settings);
  if (!desc) return null;
  const { offset, trigger, friction, bounciness, density, groups, mask } = settings;
  const scale = entity.getScale();
  return desc
    .setTranslation(offset[0] * scale.x, offset[1] * scale.y, offset[2] * scale.z)
    .setSensor(trigger)
    .setFriction(friction)
    .setRestitution(bounciness)
    .setDensity(density)
    .setCollisionGroups(((groups << 16) | mask) >>> 0)
    .setActiveCollisionTypes(RAPIER.ActiveCollisionTypes.ALL)
    .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
}
