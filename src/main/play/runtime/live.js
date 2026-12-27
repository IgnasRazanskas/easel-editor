import { Vec3 } from 'playcanvas';
import {
  applyEnvironment,
  applyLightmap,
  sceneSettings,
} from '../../projects/template/src/easel/lighting.js';
import {
  createEntities,
  loadFiles,
  textureLoader,
} from '../../projects/template/src/easel/load-scene.js';
import { reportEntities } from '../../projects/template/src/easel/package-runtime.js';
import { updateStatic } from '../../projects/template/src/easel/static-objects.js';
import { componentOf, placeElement, same, updateComponents, without } from './live-components.js';
import { updatePhysics, wakeBodies } from './live-physics.js';

/**
 * @typedef {import('playcanvas').AppBase} Application
 * @typedef {import('playcanvas').Entity} Entity
 * @typedef {object} Edit - An object that is in the scene before and after a change.
 * @property {object} before
 * @property {object} after
 * @property {Entity} entity
 */

/** Stands for the root of the scene where objects have the id of their parent. */
const ROOT = 'easel:root';

const DEFAULT_TRANSFORM = { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
const TRANSFORM_SETTERS = {
  position: 'setLocalPosition',
  rotation: 'setLocalEulerAngles',
  scale: 'setLocalScale',
};

/** Whether an object is static depends on these, and where it is. */
const PLACE_COMPONENTS = ['transform', 'rigidbody', 'character-controller', 'anim'];

/** Settings that only count while lights are baked in the editor, or that have code of their own. */
const NOT_ENVIRONMENT = [
  'gravity',
  'lightmap',
  'lightmapSizeMultiplier',
  'lightmapMaxResolution',
  'ambientBakeNumSamples',
];

/**
 * Brings the changes that are made in the editor into a scene that is running. It compares the new
 * scene with the one before, and only touches what is different, so everything else stays as the
 * game left it: a door that was opened stays open when somebody changes its color.
 */
export class LiveScene {
  /**
   * @param {Application} app
   * @param {Entity} root - What `addScene` returned.
   * @param {object} scene - The scene that was loaded.
   * @param {string | null} [path] - Its file below the `public` folder.
   */
  constructor(app, root, scene, path = null) {
    this.app = app;
    this.root = root;
    this.scene = scene;
    this.path = path;
    this.isLoaded = true;
    root.once('destroy', () => (this.isLoaded = false));
  }

  /**
   * Call this again only when it is done.
   * @param {object} scene - The whole scene as it is in the editor now.
   */
  async update(scene) {
    const previous = this.scene;
    // The game can have gone on to another scene, which this is not about.
    if (!this.isLoaded || same(previous, scene)) return;
    this.scene = scene;
    await this.change(previous, scene);
  }

  /** Changes what is different between two versions of the scene. */
  async change(previous, scene) {
    const { app, root } = this;

    const old = new Map(previous.objects.map((object) => [object.id, object]));
    const ids = new Set(scene.objects.map(({ id }) => id));
    const added = scene.objects.filter(({ id }) => !old.has(id));
    const addedIds = new Set(added.map(({ id }) => id));
    const changes = scene.objects.flatMap((after) => {
      if (!old.has(after.id)) return [];
      // What referred to an object that was deleted and is back, for example with Undo, needs the
      // new entity. So it counts as something that did not refer to anything.
      const before = forget(old.get(after.id), addedIds);
      return same(before, after) ? [] : [{ before, after }];
    });

    for (const [name, schema] of Object.entries(scene.scripts ?? {})) {
      if (!same(previous.scripts?.[name], schema)) app.scripts.addSchema(name, schema);
    }
    const { lightmap } = sceneSettings(scene.settings);
    const components = changes.flatMap(({ before, after }) =>
      after.components.filter((component) => !same(componentOf(before, component.type), component)),
    );
    // Everything downloads first, so the scene changes at once.
    const files = await loadFiles(app, [{ components }], lightmap);
    if (!this.isLoaded) return;
    await this.updateSettings(previous.settings, scene.settings);

    const entities = new Map([[ROOT, root]]);
    for (const { id } of scene.objects) {
      // The game can have destroyed some.
      const entity = old.has(id) && app.getEntityFromIndex(id);
      if (entity) entities.set(id, entity);
    }
    const started = await this.addObjects(scene, added, addedIds, entities);
    if (!this.isLoaded) return;

    const edits = changes.flatMap(({ before, after }) => {
      const entity = entities.get(after.id);
      return entity ? [{ before, after, entity }] : [];
    });
    for (const edit of edits) reparent(edit, entities);
    for (const { id } of previous.objects) {
      if (!ids.has(id)) app.getEntityFromIndex(id)?.destroy();
    }

    const maps = files.get(lightmap)?.resource;
    const context = { app, scene, files, maps, entities };
    for (const edit of edits) {
      try {
        await updateObject(context, edit);
      } catch (error) {
        console.error(`Could not change "${edit.after.name}":`, error);
      }
    }
    if (!this.isLoaded) return;
    if (sceneSettings(previous.settings).lightmap !== lightmap) updateLightmaps(context);
    orderSiblings(previous.objects, scene.objects, entities);
    updatePhysics(context, edits);
    if (edits.some(isStaticAffected)) updateStatic(app, scene.objects, entities);
    wakeBodies(app.physics); // they may have lost what they rested on

    // Scripts start here, when everything is in place.
    for (const { before, after, entity } of edits) {
      if (isEnabled(before) !== isEnabled(after)) entity.enabled = isEnabled(after);
    }
    for (const { object, entity } of started) entity.enabled = isEnabled(object);
  }

  async updateSettings(before, after) {
    if (same(before, after)) return;
    const { app } = this;
    const [from, to] = [sceneSettings(before), sceneSettings(after)];
    if (!same(from.gravity, to.gravity)) app.physics.world.gravity = new Vec3(...to.gravity);
    if (!same(without(from, ...NOT_ENVIRONMENT), without(to, ...NOT_ENVIRONMENT))) {
      await applyEnvironment(app, after, textureLoader(app));
    }
  }

  /** Creates new objects, those with a parent that was there already switched off for now. */
  async addObjects(scene, added, addedIds, entities) {
    if (added.length === 0) return [];
    const { app } = this;
    const tops = added.filter(({ parent }) => !addedIds.has(parent));
    const objects = added.map((object) =>
      addedIds.has(object.parent)
        ? object
        : { ...object, parent: object.parent ?? ROOT, enabled: false },
    );
    const holder = await createEntities(
      app,
      { ...scene, objects },
      'New objects',
      app.root,
      undefined,
      entities,
    );
    // Still in here are the children of objects that the game destroyed.
    holder.destroy();
    for (const { id } of added) if (!app.getEntityFromIndex(id)) entities.delete(id);
    if (this.isLoaded)
      this.report(
        added.filter(({ id }) => entities.has(id)),
        entities,
      );
    return tops
      .filter(({ id }) => entities.has(id))
      .map((object) => ({ object, entity: entities.get(object.id) }));
  }

  /** Tells packages of new objects as if they came with a scene of their own, below the same root. */
  report(objects, all) {
    if (objects.length === 0) return;
    const { app, path, root } = this;
    const entities = new Map(objects.map(({ id }) => [id, all.get(id)]));
    reportEntities(app, { kind: 'scene', path, root, objects, entities });
  }
}

/** Replaces references to some ids by null. */
function forget(object, ids) {
  if (ids.size === 0) return object;
  const forgetId = (_key, value) => (ids.has(value) ? null : value);
  return { ...object, components: JSON.parse(JSON.stringify(object.components), forgetId) };
}

/** True if an edit says something else about being static, or moves what can be static. */
function isStaticAffected({ before, after }) {
  return (
    before.static !== after.static ||
    before.parent !== after.parent ||
    PLACE_COMPONENTS.some((type) => !same(componentOf(before, type), componentOf(after, type)))
  );
}

function isEnabled(object) {
  return object.enabled !== false;
}

function reparent({ before, after, entity }, entities) {
  if (before.parent === after.parent) return;
  const parent = entities.get(after.parent ?? ROOT);
  if (!parent || parent === entity || parent.isDescendantOf(entity)) return;
  entity.reparent(parent);
}

async function updateObject(context, { before, after, entity }) {
  entity.name = after.name;
  const [oldTags, tags] = [before.tags ?? [], after.tags ?? []];
  if (!same(oldTags, tags)) {
    // The game can have added some of its own.
    for (const tag of oldTags) if (!tags.includes(tag)) entity.tags.remove(tag);
    for (const tag of tags) entity.tags.add(tag);
  }

  const [from, to] = [before, after].map((object) => ({
    ...DEFAULT_TRANSFORM,
    ...componentOf(object, 'transform'),
  }));
  for (const [field, setter] of Object.entries(TRANSFORM_SETTERS)) {
    if (!same(from[field], to[field])) entity[setter](...to[field]);
  }
  await updateComponents(context, entity, before, after);
  if (!same(from.position, to.position)) placeElement(context, entity, after);
  if (before.parent !== after.parent || !same(from, to)) redrawBatches(context.app, entity);
}

/** Meshes in a batch are drawn where they were when it was made. */
function redrawBatches(app, entity) {
  entity.forEach(({ render }) => {
    if (render?.batchGroupId >= 0) app.batcher?.markGroupDirty(render.batchGroupId);
  });
}

function updateLightmaps({ scene, maps, entities }) {
  for (const object of scene.objects) {
    const component = componentOf(object, 'mesh-renderer');
    const render = entities.get(object.id)?.render;
    if (render && component?.lightmapped === true) {
      applyLightmap(render, maps, object.id, component.mesh);
    }
  }
}

/** The order of children counts for the UI: what is drawn on top, and places in a layout. */
function orderSiblings(before, after, entities) {
  const old = childrenByParent(before);
  for (const [parentId, ids] of childrenByParent(after)) {
    const parent = entities.get(parentId ?? ROOT);
    if (!parent || same(old.get(parentId), ids)) continue;
    const children = ids.map((id) => entities.get(id)).filter((child) => child?.parent === parent);
    // Entities that the game added stay where they are, between or after these.
    const ours = new Set(children);
    const places = parent.children.flatMap((child, i) => (ours.has(child) ? [i] : []));
    const first = children.findIndex((child, i) => parent.children[places[i]] !== child);
    if (first < 0) continue;
    for (const child of children.slice(first)) parent.removeChild(child);
    for (let i = first; i < children.length; i++) parent.insertChild(children[i], places[i]);
  }
}

function childrenByParent(objects) {
  const children = new Map();
  for (const { id, parent } of objects) {
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(id);
  }
  return children;
}
