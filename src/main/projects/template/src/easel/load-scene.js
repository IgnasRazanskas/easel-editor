import {
  Asset,
  Color,
  Entity,
  guid,
  PROJECTION_ORTHOGRAPHIC,
  PROJECTION_PERSPECTIVE,
  Vec3,
  Vec4,
} from 'playcanvas';

/**
 * Loads scenes and prefabs made in the Easel editor. To use them in another project, copy this
 * file.
 */

const SCRIPT_PREFIX = 'script:';

const MESHES = {
  'builtin:cube': 'box',
  'builtin:sphere': 'sphere',
  'builtin:capsule': 'capsule',
  'builtin:cylinder': 'cylinder',
  'builtin:cone': 'cone',
  'builtin:plane': 'plane',
  'builtin:torus': 'torus',
};

const ASSET_TYPES = {
  texture: ['avif', 'basis', 'dds', 'hdr', 'jpeg', 'jpg', 'ktx', 'ktx2', 'png', 'webp'],
  container: ['glb', 'gltf'],
  audio: ['aac', 'm4a', 'mp3', 'ogg', 'wav'],
  css: ['css'],
  html: ['html'],
  json: ['json'],
  text: ['txt'],
  shader: ['frag', 'glsl', 'vert', 'wgsl'],
  gsplat: ['ply', 'sog'],
};

/**
 * Loads a scene file and adds it to the app. The scripts it uses must be registered first.
 * @param {import('playcanvas').AppBase} app
 * @param {string} path - Path below the `public` folder, e.g. `scenes/Main.scene.json`.
 * @returns {Promise<Entity>} The scene's root. Destroy it to unload the scene.
 */
export async function loadScene(app, path) {
  return addScene(app, await loadJson(path));
}

/**
 * Builds the entities of a parsed scene file.
 * @param {import('playcanvas').AppBase} app
 * @param {import('./types').EaselScene} scene
 * @returns {Promise<Entity>} The scene's root. Destroy it to unload the scene.
 */
export async function addScene(app, scene) {
  const root = await createEntities(app, scene, scene.name);
  root.enabled = true;
  return root;
}

/**
 * Loads a prefab file. Use {@link addPrefab} to create entities from it, as often as you like.
 * @param {string} path - Path below the `public` folder, e.g. `prefabs/Enemy.prefab.json`.
 * @returns {Promise<import('./types').EaselPrefab>}
 */
export function loadPrefab(path) {
  return loadJson(path);
}

/**
 * Creates an entity, with its children, from a prefab.
 * @param {import('playcanvas').AppBase} app
 * @param {import('./types').EaselPrefab} prefab - What {@link loadPrefab} returned.
 * @param {object} [options]
 * @param {Entity} [options.parent] - Defaults to the root of the app.
 * @param {Vec3} [options.position] - Position relative to the parent.
 * @returns {Promise<Entity>} Destroy it to remove it.
 */
export async function addPrefab(app, prefab, { parent = app.root, position = Vec3.ZERO } = {}) {
  const holder = await createEntities(app, { ...prefab, objects: withNewIds(prefab.objects) });
  const [entity] = holder.children;
  entity.setLocalPosition(position);
  entity.reparent(parent); // this starts its scripts
  holder.destroy();
  return entity;
}

async function loadJson(path) {
  const response = await fetch(import.meta.env.BASE_URL + path);
  if (!response.ok) throw new Error(`Could not load ${path}: ${response.status}`);
  return response.json();
}

/** Every entity needs an id of its own, also when the same prefab is added many times. */
function withNewIds(objects) {
  const ids = new Map(objects.map((object) => [object.id, guid.create()]));
  return JSON.parse(JSON.stringify(objects), (_key, value) => ids.get(value) ?? value);
}

/**
 * Creates the entities of a scene or prefab below a new entity. That one is disabled, so scripts
 * only start when everything is complete and they can use each other's entities.
 */
async function createEntities(app, { objects, scripts: schemas = {} }, name) {
  await addTaggedAssets(app);
  // The schemas tell the engine how to convert attribute values, e.g. [0, 1, 0] to a Vec3.
  for (const [script, schema] of Object.entries(schemas)) app.scripts.addSchema(script, schema);

  const root = new Entity(name, app);
  const entities = new Map();
  for (const object of objects) {
    const entity = createEntity(app, object);
    entities.set(object.id, entity);
    (entities.get(object.parent) ?? root).addChild(entity);
  }

  root.enabled = false;
  app.root.addChild(root);
  for (const object of objects) {
    for (const component of object.components) {
      if (!component.type.startsWith(SCRIPT_PREFIX)) continue;
      const script = component.type.slice(SCRIPT_PREFIX.length);
      const fields = Object.entries(schemas[script]?.attributes ?? {});
      await addScript(app, entities.get(object.id), script, component, fields);
    }
  }
  return root;
}

function createEntity(app, object) {
  const entity = new Entity(object.name, app);
  entity.guid = object.id; // attributes refer to entities by this id
  entity.enabled = object.enabled !== false; // its children are off with it
  if (object.tags?.length > 0) entity.tags.add(...object.tags); // for entity.findByTag
  for (const component of object.components) {
    const enabled = component.enabled !== false;
    switch (component.type) {
      case 'transform':
        entity.setLocalPosition(...component.position);
        entity.setLocalEulerAngles(...component.rotation);
        entity.setLocalScale(...component.scale);
        break;
      case 'mesh-renderer':
        entity.addComponent('render', { type: MESHES[component.mesh], enabled });
        break;
      case 'camera':
        entity.addComponent('camera', {
          fov: component.fov,
          nearClip: component.near,
          farClip: component.far,
          projection:
            component.projection === 'orthographic'
              ? PROJECTION_ORTHOGRAPHIC
              : PROJECTION_PERSPECTIVE,
          orthoHeight: component.orthoHeight ?? 5,
          clearColor: new Color(...(component.clearColor ?? [0.75, 0.75, 0.75, 1])),
          clearColorBuffer: component.clearColorBuffer !== false,
          clearDepthBuffer: component.clearDepthBuffer !== false,
          clearStencilBuffer: component.clearStencilBuffer !== false,
          rect: new Vec4(...(component.rect ?? [0, 0, 1, 1])),
          priority: component.priority ?? 0,
          frustumCulling: component.frustumCulling !== false,
          enabled,
        });
        break;
    }
  }
  return entity;
}

async function addScript(app, entity, name, { enabled = true, attributes }, fields) {
  if (!app.scripts.has(name)) {
    console.warn(`"${entity.name}" uses the script "${name}", which is not registered`);
    return;
  }
  const values = await loadAssets(app, fields, attributes);
  if (!entity.script) entity.addComponent('script');
  entity.script.create(name, { enabled, attributes: values });
}

/** Replaces asset paths by loaded assets. The engine converts all other values. */
async function loadAssets(app, fields, values) {
  const loaded = { ...values };
  for (const [name, field] of fields) {
    const value = values[name];
    if (value === undefined || value === null) continue;
    let load;
    if (field.type === 'asset') load = (path) => loadAsset(app, path);
    else if (field.type === 'json') {
      const children = field.schema.map((child) => [child.name, child]);
      load = (group) => loadAssets(app, children, group);
    } else continue;
    loaded[name] = await (field.array ? Promise.all(value.map(load)) : load(value));
  }
  return loaded;
}

/** The apps whose tagged assets were added already. */
const taggedApps = new WeakSet();

/**
 * Adds the assets that have tags in `public/asset-tags.json` to `app.assets`, without loading
 * them, so that `app.assets.findByTag('ui')` finds them. The file is made by the editor and is
 * optional.
 */
async function addTaggedAssets(app) {
  if (taggedApps.has(app)) return;
  taggedApps.add(app);
  let tags;
  try {
    const response = await fetch(import.meta.env.BASE_URL + 'asset-tags.json');
    if (!response.ok) return;
    ({ tags } = await response.json());
  } catch {
    return; // there is none, or it is not JSON
  }
  for (const [path, list] of Object.entries(tags ?? {})) {
    if (Array.isArray(list)) findOrAddAsset(app, path).tags.add(...list);
  }
}

function findOrAddAsset(app, path) {
  let asset = app.assets.find(path);
  if (!asset) {
    const extension = path.split('.').pop().toLowerCase();
    const type = Object.keys(ASSET_TYPES).find((t) => ASSET_TYPES[t].includes(extension));
    asset = new Asset(path, type ?? 'binary', { url: import.meta.env.BASE_URL + path });
    app.assets.add(asset);
  }
  return asset;
}

function loadAsset(app, path) {
  if (!path) return null;
  const asset = findOrAddAsset(app, path);
  return new Promise((resolve, reject) => {
    asset.ready(() => resolve(asset));
    asset.once('error', (message) => reject(new Error(`Could not load ${path}: ${message}`)));
    app.assets.load(asset);
  });
}
