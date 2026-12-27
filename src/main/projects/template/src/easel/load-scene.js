import {
  BoundingBox,
  Color,
  Entity,
  guid,
  LAYERID_DEPTH,
  LAYERID_SKYBOX,
  LAYERID_IMMEDIATE,
  LAYERID_UI,
  PROJECTION_ORTHOGRAPHIC,
  PROJECTION_PERSPECTIVE,
  SoundInstance3d,
  Vec3,
  Vec4,
} from 'playcanvas';
import { NO_BLEND_CLIP, NO_CLIP } from './animation.js';
import {
  lightOptions,
  applyCookie,
  applyEnvironment,
  cameraSettings,
  applyLightmap,
  sceneSettings,
} from './lighting.js';
import { findSkeleton, projectAssets } from './load-assets.js';
import {
  addPackageComponents,
  providedScene,
  reportEntities,
  trackScene,
} from './package-runtime.js';
import { particleOptions } from './particles.js';
import './post-processing.js';
import { spriteOptions } from './sprites.js';
import { addScreen, addElement, elementFile, bindElementAsset, addControls } from './world-ui.js';
import { initPhysics } from './physics.js';
import { mergeStatic } from './static-objects.js';

/**
 * Loads scenes and prefabs made in the Easel editor. To use them in another project, copy
 * the modules in `src/easel/` and install PlayCanvas and @dimforge/rapier3d-compat.
 */

const SCRIPT_PREFIX = 'script:';
const groupsByApp = new WeakMap();

/** Scenes and dynamically added prefabs share the app's batch groups. */
export function configureBatches(app, groups) {
  groupsByApp.set(app, new Map(groups.map((group) => [group.name, { ...group, ids: new Map() }])));
}

function batchGroupId(app, name, layers) {
  const group = groupsByApp.get(app)?.get(name);
  if (!group || !app.batcher || layers.length === 0) return -1;
  // One engine batch draws in a single set of layers. Never leak a mesh to other cameras.
  const key = [...layers].sort((a, b) => a - b).join(',');
  if (!group.ids.has(key)) {
    const batch = app.batcher.addGroup(name, group.dynamic, group.maxAabbSize, undefined, layers);
    group.ids.set(key, batch.id);
  }
  return group.ids.get(key);
}

const MESHES = {
  'builtin:cube': 'box',
  'builtin:sphere': 'sphere',
  'builtin:capsule': 'capsule',
  'builtin:cylinder': 'cylinder',
  'builtin:cone': 'cone',
  'builtin:plane': 'plane',
  'builtin:torus': 'torus',
};

/**
 * Loads a scene file and adds it to the app. The scripts it uses must be registered first. A package can
 * have the scene already: in a multiplayer game, the one of the server is not loaded a second time.
 * @param {import('playcanvas').AppBase} app
 * @param {string} path - Path below the `public` folder, e.g. `scenes/Main.scene.json`.
 * @returns {Promise<Entity>} The scene's root. Destroy it to unload the scene.
 */
export async function loadScene(app, path) {
  const load = async () => buildScene(app, await loadJson(path), path);
  return providedScene(app, path) ?? trackScene(app, path, load());
}

/**
 * Builds the entities of a parsed scene file.
 * @param {import('playcanvas').AppBase} app
 * @param {import('./types').EaselScene} scene
 * @param {string} [path] - Its file below the `public` folder, for packages that want to know.
 * @returns {Promise<Entity>} The scene's root. Destroy it to unload the scene.
 */
export async function addScene(app, scene, path = null) {
  return trackScene(app, path, buildScene(app, scene, path));
}

/**
 * Like {@link addScene}, with something to wait for.
 * @param {(root: Entity) => unknown} [prepare] - Gets the root when everything in the scene is there. The
 *   scripts start when its promise resolves. If it fails, the scene is removed again.
 */
export async function buildScene(app, scene, path, prepare) {
  const physics = await initPhysics(app);
  physics.world.gravity = new Vec3(...sceneSettings(scene.settings).gravity);
  const assets = projectAssets(app);
  await assets.prepare();
  await applyEnvironment(app, scene.settings, textureLoader(app));
  const entities = new Map();
  const root = await createEntities(app, scene, scene.name, app.root, undefined, entities);
  try {
    await prepare?.(root);
  } catch (error) {
    root.destroy();
    throw error;
  }
  if (!root.parent) return root; // someone destroyed it, or the game ended
  const { objects } = scene;
  reportEntities(app, { kind: 'scene', path, root, objects, entities });
  root.enabled = true;
  return root;
}

/** The files that prefabs were loaded from, and scenes that packages load. */
const paths = new WeakMap();

/** The path of what {@link loadPrefab} or {@link loadSceneFile} returned. */
export const pathOf = (contents) => paths.get(contents) ?? null;

/** Loads a scene file for a package, which adds it later. */
export async function loadSceneFile(path) {
  const scene = await loadJson(path);
  paths.set(scene, path);
  return scene;
}

/**
 * Loads a prefab file. Use {@link addPrefab} to create entities from it, as often as you like.
 * @param {string} path - Path below the `public` folder, e.g. `prefabs/Enemy.prefab.json`.
 * @returns {Promise<import('./types').EaselPrefab>}
 */
export async function loadPrefab(path) {
  const prefab = await loadJson(path);
  paths.set(prefab, path);
  return prefab;
}

/**
 * Creates an entity, with its children, from a prefab.
 * @param {import('playcanvas').AppBase} app
 * @param {import('./types').EaselPrefab} prefab - What {@link loadPrefab} returned.
 * @param {object} [options]
 * @param {Entity} [options.parent] - Defaults to the root of the app.
 * @param {Vec3} [options.position] - Position relative to the parent.
 * @param {(entity: Entity) => void} [options.prepare] - Gets the entity before its scripts start.
 * @returns {Promise<Entity>} Destroy it to remove it.
 */
export async function addPrefab(
  app,
  prefab,
  { parent = app.root, position = Vec3.ZERO, prepare } = {},
) {
  await initPhysics(app);
  const objects = withNewIds(prefab.objects);
  const entities = new Map();
  const holder = await createEntities(
    app,
    { ...prefab, objects },
    undefined,
    parent,
    position,
    entities,
  );
  const [entity] = holder.children;
  prepare?.(entity);
  const path = pathOf(prefab);
  reportEntities(app, { kind: 'prefab', path, root: entity, objects, entities });
  entity.reparent(parent); // this starts its scripts
  holder.destroy();
  return entity;
}

/** Loads images for the lights and the sky. One that cannot be loaded is reported. */
export function textureLoader(app) {
  return async (path) => (await projectAssets(app).loadAll([path])).get(path)?.resource;
}

async function loadJson(path) {
  const response = await fetch(import.meta.env.BASE_URL + path);
  if (!response.ok) throw new Error(`Could not load ${path}: ${response.status}`);
  return response.json();
}

/** Every entity needs an id of its own, also when the same prefab is added many times. */
function withNewIds(objects) {
  const ids = new Map(objects.map((object) => [object.id, guid.create()]));
  // A label, translation key or even a component type can equal a short object id.
  return objects.map((object) => ({
    ...object,
    id: ids.get(object.id),
    parent: ids.get(object.parent) ?? object.parent,
    components: object.components.map(({ type, ...data }) => {
      if (type === 'element' || type === 'layout-group') return { type, ...data };
      if (type === 'scroll-view') {
        data.viewport = ids.get(data.viewport) ?? data.viewport;
        data.content = ids.get(data.content) ?? data.content;
        return { type, ...data };
      }
      return {
        type,
        ...JSON.parse(JSON.stringify(data), (_key, value) => ids.get(value) ?? value),
      };
    }),
  }));
}

/**
 * Creates the entities of a scene or prefab below a new entity. That one is disabled, so scripts
 * only start when everything is complete and they can use each other's entities.
 * @param {Map<string, Entity>} [entities] - Entities that exist already, by the id that objects
 *   have as their parent or refer to. The new ones are added to it.
 */
export async function createEntities(
  app,
  { objects, scripts: schemas = {}, settings },
  name,
  parent = app.root,
  position,
  entities = new Map(),
) {
  await projectAssets(app).prepare();
  const { lightmap } = sceneSettings(settings);
  const files = await loadFiles(app, objects, lightmap);
  const maps = files.get(lightmap)?.resource;
  // The schemas tell the engine how to convert attribute values, e.g. [0, 1, 0] to a Vec3.
  for (const [script, schema] of Object.entries(schemas)) app.scripts.addSchema(script, schema);

  const root = new Entity(name, app);
  const cookies = [];
  for (const object of objects) {
    const entity = createEntity(app, object);
    const light = object.components.find((component) => component.type === 'light');
    if (entity.light && light) cookies.push(applyCookie(entity.light, light, textureLoader(app)));
    entities.set(object.id, entity);
    (entities.get(object.parent) ?? root).addChild(entity);
  }

  await Promise.all(cookies);
  root.enabled = false;
  app.fire('entities:prepare', root, settings); // for the editor, which waits until they are complete
  parent.addChild(root);
  // Build prefab bodies at their final world poses before reparenting starts their scripts.
  if (position) root.children[0].setLocalPosition(position);
  // Screens and parent rectangles must exist before children resolve their anchors.
  for (const object of objects) {
    const entity = entities.get(object.id);
    const screen = object.components.find((c) => c.type === 'screen');
    const element = object.components.find((c) => c.type === 'element');
    if (screen) addScreen(entity, screen);
    if (element) {
      const target = addElement(entity, element);
      bindElementAsset(target, element, files.get(elementFile(element)));
    }
  }
  // These refer to other entities, so all of them have to be there.
  for (const object of objects) {
    const entity = entities.get(object.id);
    addControls(entity, object.components, entities);
    for (const component of object.components) {
      addFileComponent(app, entity, component, files, entities, maps);
      if (!component.type.startsWith(SCRIPT_PREFIX)) continue;
      const script = component.type.slice(SCRIPT_PREFIX.length);
      const fields = Object.entries(schemas[script]?.attributes ?? {});
      await addScript(app, entity, script, component, fields);
    }
  }
  app.physics.addEntities(objects, entities);
  await addPackageComponents(app, objects, entities);
  mergeStatic(app, objects, entities);
  return root;
}

/**
 * Adds a component that draws or plays files. Does nothing for one of another type. A camera is there
 * already and only gets its effects.
 */
export function addFileComponent(app, entity, component, files, entities, maps) {
  if (component.type === 'camera') applyPostProcessing(entity.camera, component, files);
  if (component.type === 'mesh-renderer') {
    addRender(app, entity, component, files, entities);
    if (entity.render && component.lightmapped === true && maps)
      applyLightmap(entity.render, maps, entity.guid, component.mesh);
  }
  if (component.type === 'anim') addAnim(entity, component, files);
  if (component.type === 'sprite') {
    const asset = files.get(component.asset);
    if (asset?.type === 'sprite' && asset.resource)
      entity.addComponent('sprite', {
        ...spriteOptions(component, asset),
        layers: layerIds(app, component),
      });
  }
  if (component.type === 'particle-system') {
    const map = files.get(component.colorMap);
    entity.addComponent('particlesystem', {
      ...particleOptions(component, map?.type === 'texture' ? map.resource : null),
      layers: layerIds(app, component),
    });
  }
  if (component.type === 'gsplat') {
    const asset = files.get(component.asset);
    if (asset?.type === 'gsplat' && asset.resource) {
      entity.addComponent('gsplat', {
        asset,
        layers: layerIds(app, component),
        castShadows: component.castShadows === true,
        enabled: component.enabled !== false,
      });
    }
  }
  if (component.type === 'sound') addSound(entity, component, files);
  if (component.type === 'audio-listener') {
    entity.addComponent('audiolistener', { enabled: component.enabled !== false });
  }
}

/**
 * Loads the assets used by objects. Returns them by path, without those that could not be loaded.
 */
export async function loadFiles(app, objects, lightmap) {
  const assets = projectAssets(app);
  const components = objects.flatMap((object) => object.components);
  const renderers = components.filter(({ type }) => type === 'mesh-renderer');
  const anims = components.filter(({ type }) => type === 'anim');
  const sounds = components.filter(({ type }) => type === 'sound');
  const uiFiles = components.filter(({ type }) => type === 'element').map(elementFile);
  for (const path of uiFiles) {
    if (path && assets.find(path).type === 'texture') assets.useImage(path, true);
  }
  const files = await assets.loadAll([
    ...uiFiles,
    lightmap,
    ...renderers.map(({ mesh }) => (mesh in MESHES ? null : mesh)),
    ...renderers.flatMap(({ materials = [] }) => materials),
    ...anims.map(({ clip, graph }) => graph ?? clip),
    ...components.filter(({ type }) => type === 'camera').map((camera) => camera.postProcessing),
    ...components.filter(({ type }) => type === 'particle-system').map(({ colorMap }) => colorMap),
    ...components
      .filter(({ type }) => type === 'gsplat' || type === 'sprite')
      .map(({ asset }) => asset),
    ...sounds.flatMap(({ slots = {} }) => Object.values(slots).map(({ audio }) => audio)),
  ]);
  const graphs = anims.flatMap(({ graph }) => files.get(graph)?.resource ?? []);
  const played = graphs.flatMap((graph) => graph.clips);
  const clips = await assets.loadAll(played.map(({ clip }) => clip));
  return new Map([...files, ...clips]);
}

/** The ids of the layers of a component. Those that are not in the Game Settings are left out. */
export function layerIds(app, component) {
  const names = new Set(component.layers ?? ['World']);
  return [...names].flatMap((name) => app.scene.layers.getLayerByName(name)?.id ?? []);
}

function createEntity(app, object) {
  const entity = new Entity(object.name, app);
  entity.guid = object.id; // attributes refer to entities by this id
  entity.enabled = object.enabled !== false; // its children are off with it
  if (object.tags?.length > 0) entity.tags.add(...object.tags); // for entity.findByTag
  for (const component of object.components) {
    switch (component.type) {
      case 'transform':
        if (component.position) entity.setLocalPosition(...component.position);
        if (component.rotation) entity.setLocalEulerAngles(...component.rotation);
        if (component.scale) entity.setLocalScale(...component.scale);
        break;
      case 'light':
        entity.addComponent('light', lightData(app, component));
        break;
      case 'camera':
        entity.addComponent('camera', cameraData(app, component));
        break;
    }
  }
  return entity;
}

/** What the engine calls the settings of a light, without its cookie. */
export function lightData(app, component) {
  return {
    ...lightOptions(component),
    layers: layerIds(app, component),
    enabled: component.enabled !== false,
  };
}

/** What the engine calls the settings of a camera. */
export function cameraData(app, component) {
  return {
    ...cameraSettings(app),
    layers: [
      ...layerIds(app, component),
      LAYERID_DEPTH,
      LAYERID_SKYBOX,
      LAYERID_IMMEDIATE,
      LAYERID_UI,
    ],
    fov: component.fov ?? 60,
    nearClip: component.near ?? 0.1,
    farClip: component.far ?? 1000,
    projection:
      component.projection === 'orthographic' ? PROJECTION_ORTHOGRAPHIC : PROJECTION_PERSPECTIVE,
    orthoHeight: component.orthoHeight ?? 5,
    clearColor: new Color(...(component.clearColor ?? [0.75, 0.75, 0.75, 1])),
    clearColorBuffer: component.clearColorBuffer !== false,
    clearDepthBuffer: component.clearDepthBuffer !== false,
    clearStencilBuffer: component.clearStencilBuffer !== false,
    rect: new Vec4(...(component.rect ?? [0, 0, 1, 1])),
    priority: component.priority ?? 0,
    frustumCulling: component.frustumCulling !== false,
    enabled: component.enabled !== false,
  };
}

/** Gives a camera the effects of its profile. */
export function applyPostProcessing(camera, component, files) {
  const profile = files.get(component.postProcessing)?.resource;
  // Most cameras never have any, and then nothing is made for them.
  if (profile) camera.postProcessing.use(profile);
}

function addRender(app, entity, component, files, entities) {
  const { mesh, materials = [], rootBone, bounds, enabled = true } = component;
  const asset = files.get(mesh);
  if (!(mesh in MESHES) && !asset) return; // loading it has told what is wrong
  const layers = layerIds(app, component);
  entity.addComponent('render', {
    layers,
    castShadows: component.castShadows !== false,
    receiveShadows: component.receiveShadows !== false,
    batchGroupId:
      component.lightmapped === true ? -1 : batchGroupId(app, component.batchGroup, layers),
    ...(asset ? { asset } : { type: MESHES[mesh] }),
    materialAssets: materials.map((path) => files.get(path) ?? null),
    enabled,
  });
  if (bounds) {
    const { center, halfExtents } = bounds;
    entity.render.customAabb = new BoundingBox(new Vec3(...center), new Vec3(...halfExtents));
  }
  const bones = asset?.resource.meshes.flatMap(({ skin }) => skin?.boneNames ?? []) ?? [];
  if (bones.length > 0) {
    entity.render.rootBone = entities.get(rootBone) ?? findSkeleton(entity, bones);
  }
}

function addAnim(entity, component, files) {
  const { clip, graph, speed = 1, loop = true, autoplay = true, enabled = true } = component;
  entity.addComponent('anim', { speed, activate: autoplay, enabled });
  if (graph) {
    const resource = files.get(graph)?.resource;
    if (!resource) return;
    entity.anim.loadStateGraph(resource);
    for (const { clip: path, isBlended, ...part } of resource.clips) {
      const track = files.get(path)?.resource ?? (isBlended ? NO_BLEND_CLIP : NO_CLIP);
      entity.anim.assignAnimation(part.path, track, part.layer, part.speed, part.loop);
    }
  } else if (files.has(clip)) {
    const name = clip.split('/').pop().replace('.anim.glb', '').replaceAll('.', ' ');
    entity.anim.assignAnimation(name, files.get(clip).resource, undefined, 1, loop);
  }
}

function addSound(entity, { enabled = true, positional = false, slots = {} }, files) {
  entity.addComponent('sound', { enabled, positional });
  for (const [name, settings] of Object.entries(slots)) {
    const {
      audio,
      volume,
      pitch,
      loop,
      autoplay: autoPlay,
      refDistance = 1,
      maxDistance = 10_000,
      rollOffFactor = 1,
    } = settings;
    const asset = files.get(audio);
    const slot = entity.sound.addSlot(name, {
      asset: asset?.type === 'audio' ? asset : null,
      volume,
      pitch,
      loop,
      autoPlay,
    });
    // PlayCanvas sets distances on the component. Apply each slot's settings to its own voice.
    slot?.on('play', (instance) => {
      if (!(instance instanceof SoundInstance3d)) return;
      instance.refDistance = refDistance;
      instance.maxDistance = maxDistance;
      instance.rollOffFactor = rollOffFactor;
    });
  }
}

export async function addScript(app, entity, name, { enabled = true, attributes }, fields) {
  if (!app.scripts.has(name)) {
    console.warn(`"${entity.name}" uses the script "${name}", which is not registered`);
    return;
  }
  const values = await loadAssets(app, fields, attributes);
  if (!entity.script) entity.addComponent('script');
  const script = entity.script.create(name, { enabled, attributes: values });
  if (script) reportUnset(entity, `the script "${name}"`, fields, script);
}

/** Logs an error for every attribute marked `@required` that has no value. */
export function reportUnset(entity, owner, fields, values, prefix = '') {
  const isUnset = (value) => value === null || value === undefined || value === '';
  for (const [name, field] of fields) {
    const value = values[name] === undefined ? field.default : values[name];
    const items = field.array ? (value ?? []) : [value];
    if (field.required && (items.length === 0 || items.some(isUnset))) {
      console.error(
        `"${entity.name}": the required attribute "${prefix}${name}" of ${owner} is not set`,
      );
    }
    if (field.type !== 'json') continue;
    const children = field.schema.map((child) => [child.name, child]);
    items.forEach((item, index) => {
      const at = `${prefix}${name}${field.array ? `[${index}]` : ''}.`;
      if (item) reportUnset(entity, owner, children, item, at);
    });
  }
}

const referencesByApp = new WeakMap();

/**
 * What a script gets for an Entity attribute that names a prefab: a disabled entity that is not in
 * the scene, without components. `instantiate(options)` adds the prefab, like {@link addPrefab}.
 */
export function prefabReference(app, path) {
  if (!referencesByApp.has(app)) referencesByApp.set(app, new Map());
  const references = referencesByApp.get(app);
  if (!references.has(path)) {
    const reference = loadPrefab(path).then(
      (prefab) => {
        const entity = new Entity(prefab.objects[0]?.name, app);
        entity.enabled = false;
        entity.prefab = path;
        entity.instantiate = (options) => addPrefab(app, prefab, options);
        return entity;
      },
      (error) => {
        console.error(error.message);
        return null;
      },
    );
    references.set(path, reference);
  }
  return references.get(path);
}

/**
 * Replaces asset paths by loaded assets, and prefab paths of entities by references to them. The
 * engine converts all other values.
 */
export async function loadAssets(app, fields, values) {
  const loaded = { ...values };
  for (const [name, field] of fields) {
    const value = values[name];
    if (value === undefined || value === null) continue;
    let load;
    if (field.type === 'asset') load = (path) => (path ? projectAssets(app).load(path) : null);
    else if (field.type === 'json') {
      const children = field.schema.map((child) => [child.name, child]);
      load = (group) => loadAssets(app, children, group);
    } else if (field.type === 'entity') {
      load = (id) => (id?.endsWith?.('.prefab.json') ? prefabReference(app, id) : id);
    } else continue;
    loaded[name] = await (field.array ? Promise.all(value.map(load)) : load(value));
  }
  return loaded;
}
