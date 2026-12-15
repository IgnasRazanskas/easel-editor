import { Asset, Entity } from 'playcanvas';

/**
 * Loads scenes made in the Easel editor. To use Easel scenes in another project, copy this file.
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
  const response = await fetch(import.meta.env.BASE_URL + path);
  if (!response.ok) throw new Error(`Could not load ${path}: ${response.status}`);
  return addScene(app, await response.json());
}

/** Builds the entities of a parsed scene file. */
export async function addScene(app, scene) {
  // The schemas tell the engine how to convert attribute values, e.g. [0, 1, 0] to a Vec3.
  const schemas = scene.scripts ?? {};
  for (const [name, schema] of Object.entries(schemas)) app.scripts.addSchema(name, schema);

  const root = new Entity(scene.name, app);
  const entities = new Map();
  for (const object of scene.objects) {
    const entity = createEntity(app, object);
    entities.set(object.id, entity);
    (entities.get(object.parent) ?? root).addChild(entity);
  }

  // Scripts start once the scene is complete, so they can use each other's entities.
  root.enabled = false;
  app.root.addChild(root);
  for (const object of scene.objects) {
    for (const component of object.components) {
      if (!component.type.startsWith(SCRIPT_PREFIX)) continue;
      const name = component.type.slice(SCRIPT_PREFIX.length);
      const fields = Object.entries(schemas[name]?.attributes ?? {});
      await addScript(app, entities.get(object.id), name, component, fields);
    }
  }
  root.enabled = true;
  return root;
}

function createEntity(app, object) {
  const entity = new Entity(object.name, app);
  entity.guid = object.id; // attributes refer to entities by this id
  for (const component of object.components) {
    switch (component.type) {
      case 'transform':
        entity.setLocalPosition(...component.position);
        entity.setLocalEulerAngles(...component.rotation);
        entity.setLocalScale(...component.scale);
        break;
      case 'mesh-renderer':
        entity.addComponent('render', { type: MESHES[component.mesh] });
        break;
      case 'camera':
        entity.addComponent('camera', {
          fov: component.fov,
          nearClip: component.near,
          farClip: component.far,
        });
        break;
    }
  }
  return entity;
}

async function addScript(app, entity, name, { enabled, attributes }, fields) {
  if (!app.scripts.has(name)) {
    console.warn(`The scene uses the script "${name}", which is not registered`);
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

function loadAsset(app, path) {
  if (!path) return null;
  let asset = app.assets.find(path);
  if (!asset) {
    const extension = path.split('.').pop().toLowerCase();
    const type = Object.keys(ASSET_TYPES).find((t) => ASSET_TYPES[t].includes(extension));
    asset = new Asset(path, type ?? 'binary', { url: import.meta.env.BASE_URL + path });
    app.assets.add(asset);
  }
  return new Promise((resolve, reject) => {
    asset.ready(() => resolve(asset));
    asset.once('error', (message) => reject(new Error(`Could not load ${path}: ${message}`)));
    app.assets.load(asset);
  });
}
