import { BLEND_NONE } from 'playcanvas';

/**
 * Objects that are Static in the editor never move while the game runs, so their meshes can be drawn
 * together: those that are near each other and look the same become one mesh. The entities stay as
 * they are, for scripts and physics.
 *
 * @typedef {import('playcanvas').AppBase} AppBase
 * @typedef {import('playcanvas').Entity} Entity
 * @typedef {import('./types').EaselObject} EaselObject
 * @typedef {{ isStatic: boolean, isMoved: boolean }} State - Whether an entity is static, and whether
 *   physics or an animation moves it, or something that it is in.
 */

/**
 * Meshes are drawn together in squares of this many metres, seen from above. What is behind the
 * camera can still be left out then, and an entity that is destroyed only changes its own square.
 */
const SQUARE = 32;
/** One of them changing means making its group again, so that has to be fast. */
const MAX_MESHES = 128;
/** As many as indices of 16 bits can tell apart. */
const MAX_VERTICES = 65_535;
/** Drawing a mesh with more vertices by itself costs little compared to them. */
const DETAILED = 5_000;
/** Every copy takes memory, so many of one mesh stay apart, unless it is as simple as a box. */
const MANY_VERTICES = 200_000;
const SIMPLE = 100;

const NEITHER = { isStatic: false, isMoved: false };

/** @type {WeakMap<Entity, State>} */
const states = new WeakMap();
/** The group that entities were put in here. @type {WeakMap<Entity, number>} */
const groups = new WeakMap();
/** Groups without entities, by their layers, to use again. @type {WeakMap<AppBase, Map<string, number[]>>} */
const emptyGroups = new WeakMap();
/**
 * Apps that draw each static object by itself. Shared with the other copies of this file, as the scripts
 * of a project can use one of their own.
 * @type {WeakSet<AppBase>}
 */
const unmerged = (globalThis[Symbol.for('easel.unmerged')] ??= new WeakSet());

/**
 * Has an app draw each static object by itself from now on, for the editor, where the user moves them
 * while the game runs.
 * @param {AppBase} app
 */
export function keepStaticApart(app) {
  unmerged.add(app);
}

/**
 * Draws the static ones of new entities together. Call it when they are complete, and before they are
 * enabled for the first time.
 * @param {AppBase} app
 * @param {EaselObject[]} objects - Parents before what is in them.
 * @param {Map<string, Entity>} entities - By the ids of their objects.
 */
export function mergeStatic(app, objects, entities) {
  const found = findStatic(objects, entities);
  if (found.length === 0) return;
  if (!unmerged.has(app)) merge(app, found);
  const added = found.map(({ entity }) => entity);
  app.fire('static:change', { added, removed: [] });
}

/**
 * @param {AppBase} app
 * @param {{ object: EaselObject, entity: Entity }[]} found
 */
function merge(app, found) {
  const meshes = found.flatMap(({ object, entity }) => mergeable(object, entity) ?? []);
  const copies = new Map();
  for (const { mesh } of meshes.flatMap(({ parts }) => parts)) {
    copies.set(mesh, (copies.get(mesh) ?? 0) + verticesOf(mesh));
  }
  const isTooMuch = ({ mesh }) => verticesOf(mesh) > SIMPLE && copies.get(mesh) > MANY_VERTICES;

  const alike = new Map();
  for (const item of meshes) {
    if (item.parts.some(isTooMuch)) continue;
    if (!alike.has(item.key)) alike.set(item.key, []);
    alike.get(item.key).push(item);
  }
  for (const items of alike.values()) {
    for (const group of split(items)) if (group.length > 1) draw(app, group);
  }
}

/**
 * Brings running entities up to date after their objects changed in the editor. What is not static
 * anymore is drawn by itself again. What became static is only drawn with others after a restart.
 */
export function updateStatic(app, objects, entities) {
  const before = new Set([...entities.values()].filter((entity) => states.get(entity)?.isStatic));
  const added = findStatic(objects, entities).map(({ entity }) => entity);
  for (const entity of added) before.delete(entity);
  for (const { render } of [...before].filter(isMerged)) render.batchGroupId = -1;
  app.fire('static:change', { added, removed: [...before] });
}

/** An edit can have replaced its Mesh Renderer, or given it a Batch Group. */
function isMerged(entity) {
  return groups.has(entity) && entity.render?.batchGroupId === groups.get(entity);
}

/** The objects that are static, with their entities. */
function findStatic(objects, entities) {
  const known = new Map();
  const found = [];
  for (const object of objects) {
    const entity = entities.get(object.id);
    const parent = known.get(object.parent) ?? states.get(entities.get(object.parent)) ?? NEITHER;
    const isMoved = parent.isMoved || object.components.some(isMoving);
    const isStatic = object.static ?? parent.isStatic;
    const state = { isStatic: isStatic && !isMoved, isMoved };
    // What is in something that moves can be marked as static, but does not stay where it is.
    known.set(object.id, { isStatic, isMoved });
    if (!entity) continue; // the game destroyed it
    states.set(entity, state);
    if (state.isStatic) found.push({ object, entity });
  }
  return found;
}

/** Whether a component moves the object by itself. Scripts can, but that is for the user to know. */
function isMoving({ type, bodyType = 'dynamic' }) {
  if (type === 'rigidbody') return bodyType !== 'static';
  return type === 'character-controller' || type === 'anim';
}

/** The parts of the mesh of an object, and a key that those have in common that can be merged. */
function mergeable(object, { render }) {
  const component = object.components.find(({ type }) => type === 'mesh-renderer');
  // Baked light belongs to one mesh. Bounds of its own are for shaders that move a mesh.
  if (!render || !component || component.batchGroup || component.lightmapped || component.bounds) {
    return null;
  }
  const parts = render.meshInstances ?? [];
  if (parts.length === 0 || render.layers.length === 0 || !parts.every(canMerge)) return null;
  const { center } = parts[0].aabb;
  const key = [
    Math.floor(center.x / SQUARE),
    Math.floor(center.z / SQUARE),
    [...render.layers].sort((a, b) => a - b),
    render.castShadows,
    render.receiveShadows,
    ...parts.flatMap(({ material, mesh }) => [material.id, mesh.vertexBuffer.format.batchingHash]),
  ].join();
  return { render, parts, key };
}

function canMerge({ mesh, material, skinInstance, morphInstance, aabb }) {
  if (skinInstance || morphInstance || !mesh.vertexBuffer || !material) return false;
  // Transparent meshes are drawn from back to front, one by one.
  if (material.blendType !== BLEND_NONE || verticesOf(mesh) > DETAILED) return false;
  const { x, y, z } = aabb.halfExtents;
  return Math.max(x, y, z) * 2 <= SQUARE;
}

function verticesOf(mesh) {
  return mesh.vertexBuffer?.getNumVertices() ?? 0;
}

function split(items) {
  const parts = [];
  let vertices = Infinity;
  for (const item of items) {
    const more = item.parts.reduce((sum, { mesh }) => sum + verticesOf(mesh), 0);
    if (vertices + more > MAX_VERTICES || parts.at(-1).length >= MAX_MESHES) {
      parts.push([]);
      vertices = 0;
    }
    parts.at(-1).push(item);
    vertices += more;
  }
  return parts;
}

/** Gives meshes to the engine, which merges them before it draws them for the first time. */
function draw(app, items) {
  if (!app.batcher) return;
  const { layers } = items[0].render;
  const key = [...layers].sort((a, b) => a - b).join();
  if (!emptyGroups.has(app)) emptyGroups.set(app, new Map());
  const empty = emptyGroups.get(app);
  if (!empty.has(key)) empty.set(key, []);
  const id =
    empty.get(key).pop() ??
    app.batcher.addGroup('Static', false, Number.POSITIVE_INFINITY, undefined, [...layers]).id;
  let left = items.length;
  for (const { render } of items) {
    render.batchGroupId = id;
    groups.set(render.entity, id);
    render.entity.once('destroy', () => {
      if (--left === 0) empty.get(key).push(id);
    });
  }
}
