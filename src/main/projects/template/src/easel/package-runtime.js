import { Asset, Color, Curve, CurveSet, Entity, Vec2, Vec3, Vec4 } from 'playcanvas';
import { projectAssets } from './load-assets.js';
import {
  addPrefab,
  buildScene,
  loadPrefab,
  loadSceneFile,
  pathOf,
  prefabReference,
  reportUnset,
} from './load-scene.js';
import { showSceneLoading } from './loading.js';

/**
 * Runs the packages of a game: `setup` in the index module of their `game/` folder, and the
 * components that they add. `startup.js` and `load-scene.js` need this file next to them.
 * See docs/packages.md of Easel for how to write a package.
 *
 * @typedef {import('playcanvas').AppBase} Application
 * @typedef {object} ComponentHooks
 * @property {(entity: Entity, data: object) => unknown} add - Returns what `entity.<property>` is. The
 *   data has every field, with entities, assets, vectors, colors and curves as objects.
 * @property {(component: any, data: object) => void} [update] - Applies a change that is made in Easel
 *   during Play. Without it, the component is removed and added again.
 * @property {(component: any) => void} [remove]
 *
 * @typedef {object} NewEntities - The objects of a scene or prefab that are in the game now. Only to read.
 * @property {'scene' | 'prefab'} kind
 * @property {string | null} path - Its file below `public/`, or null if it did not come from one.
 * @property {Entity} root - The root of the scene, or the top entity of the prefab.
 * @property {object[]} objects - As in the file. Those of a prefab have new ids.
 * @property {Map<string, Entity>} entities - By the ids of the objects.
 *
 * @typedef {object} PackageGame - What `setup(app, game)` gets.
 * @property {{ name: string, title: string, version: string }} package
 * @property {import('./game-settings.js').GameSettings} settings - A copy of the Game Settings.
 * @property {(name: string, value: unknown) => void} addToApp - Gives scripts `app.<name>`.
 * @property {(type: string, hooks: ComponentHooks) => void} addComponent - Says what a type of
 *   component does that a file in `components/` describes.
 * @property {(entity: Entity, type: string, data?: object) => Promise<any>} attach - Adds a component
 *   from code. Resolves to it, or to null if the entity was destroyed or the component is disabled.
 * @property {(entity: Entity, type: string) => void} detach - Removes a component, if it is there.
 * @property {(listener: (added: NewEntities) => void | (() => void)) => void} onEntities - Calls it
 *   for each scene and prefab, before its scripts start. What it returns runs when that is gone.
 * @property {typeof loadPrefab} loadPrefab
 * @property {(prefab: object, options?: object) => Promise<Entity>} addPrefab
 * @property {(path: string) => Promise<object>} loadScene - Loads the file of a scene, without adding it.
 * @property {(scene: object, options?: { prepare?: (root: Entity) => unknown }) => Promise<Entity>} addScene
 *   Adds what `loadScene` returned. Its scripts wait for `prepare`. If that fails, the scene is removed.
 * @property {(path: string) => Promise<Entity> | null} findScene - The root of the scene with that path
 *   that is there or being loaded, whoever loads it.
 * @property {(listener: (path: string) => Entity | Promise<Entity> | null | undefined) => void} onLoadScene
 *   Calls it when the game loads a scene by its path. What it returns is used instead of loading one.
 * @property {(path: string) => () => void} showLoading - Shows the loading screen of the game for the
 *   scene with that path, until the function that it returns is called.
 * @property {(path: string) => string} assetUrl - The address of a file in `assets/` of the package.
 */

/**
 * @typedef {object} RunningPackage
 * @property {string} name
 * @property {string} title
 * @property {string} version
 * @property {boolean} [failed]
 * @property {() => void} [cleanup] - What `setup` returned.
 * @property {Function[]} listeners - Those of `onEntities`.
 * @property {Function[]} providers - Those of `onLoadScene`.
 */

/**
 * What is known of the packages of an app.
 * @typedef {object} Runtime
 * @property {Map<string, RunningPackage>} packages - By their names, in the order in which they start.
 * @property {Map<string, object>} types - The types of components, with `hooks` if they work.
 * @property {Map<Entity, Map<string, { type: object, hooks: ComponentHooks, component: any }>>}
 *   added - The components of each entity, by their types.
 * @property {Set<{ item: RunningPackage, cleanup: () => void }>} cleanups - What `onEntities` returned
 *   for scenes and prefabs that are still there.
 * @property {Map<string, RunningPackage>} appNames - Who added what to the app.
 * @property {Set<{ path: string, loading: Promise<Entity> }>} scenes - Those that are there or being
 *   loaded, the oldest first.
 * @property {Set<string>} reported - The types that the console says are left out.
 */

/** What Easel itself gives to the app and to some entities. */
const EASEL_PROPERTIES = ['physics'];

// Shared with the copy of this file that scripts of a project import in Play.
const runtimes = (globalThis[Symbol.for('easel.packages')] ??= new WeakMap());

/** @returns {Runtime} */
function runtimeOf(app) {
  if (!runtimes.has(app)) {
    runtimes.set(app, {
      packages: new Map(),
      types: new Map(),
      added: new Map(),
      cleanups: new Set(),
      appNames: new Map(),
      scenes: new Set(),
      reported: new Set(),
    });
  }
  return runtimes.get(app);
}

/** True for a type like `inventory:container`, and for older ones that a package of the app has. */
export function isPackageType(app, type) {
  return runtimeOf(app).types.has(type) || (type.includes(':') && !type.startsWith('script:'));
}

/**
 * Runs the packages one after the other, before physics, scripts and the scene. One that fails is
 * left out, with those that need it, and the game still starts.
 * @param {Application} app
 * @param {object[]} entries - Those of `packageScripts` that are about a `package`.
 * @param {import('./game-settings.js').GameSettings} settings
 */
export async function startPackages(app, entries, settings) {
  if (entries.length === 0) return;
  const runtime = runtimeOf(app);
  app.once('destroy', () => stopPackages(runtime));
  for (const { package: about, needs = [], components = [], load } of entries) {
    const item = { ...about, listeners: [], providers: [] };
    runtime.packages.set(item.name, item);
    for (const type of components) runtime.types.set(type.type, { ...type, package: item });
    const missing = needs.map((name) => runtime.packages.get(name)).find((other) => other?.failed);
    if (missing) {
      item.failed = true;
      console.error(`${item.title} did not start, because it needs ${missing.title}.`);
    } else if (load) {
      try {
        const { setup } = await load();
        if (typeof setup !== 'function') {
          throw new Error('The index module in game/ has to export a function called setup.');
        }
        const cleanup = await setup(app, gameFor(app, runtime, item, settings));
        if (typeof cleanup === 'function') item.cleanup = cleanup;
      } catch (error) {
        item.failed = true;
        item.listeners = [];
        item.providers = [];
        for (const type of runtime.types.values()) if (type.package === item) delete type.hooks;
        for (const [name, owner] of runtime.appNames) if (owner === item) delete app[name];
        console.error(`${item.title} could not start, so the game runs without it:`, error);
      }
    }
  }
}

/** In reverse, so that a package is still there for those that need it. */
function stopPackages(runtime) {
  for (const item of [...runtime.packages.values()].reverse()) {
    for (const [entity, components] of [...runtime.added]) {
      for (const [name, { type }] of [...components]) {
        if (type.package === item) removeComponent(runtime, entity, name);
      }
    }
    for (const entry of [...runtime.cleanups].reverse()) {
      if (entry.item === item) cleanUp(runtime, entry);
    }
    item.listeners = [];
    item.providers = [];
    attempt(`${item.title} could not stop:`, () => item.cleanup?.());
  }
}

/** @returns {PackageGame} */
function gameFor(app, runtime, item, settings) {
  return {
    package: { name: item.name, title: item.title, version: item.version },
    // A copy, so that no package can change them for the others.
    settings: structuredClone(settings),
    addToApp(name, value) {
      const other = runtime.appNames.get(name);
      if (other || name in app || EASEL_PROPERTIES.includes(name)) {
        const owner = other ? `${other.title} uses that name` : 'the app has that already';
        throw new Error(`Cannot add app.${name}, as ${owner}.`);
      }
      runtime.appNames.set(name, item);
      app[name] = value;
    },
    addComponent(name, hooks) {
      const type = runtime.types.get(name);
      if (type?.package !== item) {
        throw new Error(`No file in components/ of ${item.title} has the type "${name}".`);
      }
      if (type.hooks) throw new Error(`The component "${name}" was added already.`);
      if (typeof hooks?.add !== 'function') {
        throw new Error(`The component "${name}" needs a function called add.`);
      }
      const { property } = type;
      const other = [...runtime.types.values()].find(
        ({ hooks, property }) => hooks && property === type.property,
      );
      if (other || property in app.root || EASEL_PROPERTIES.includes(property)) {
        const owner = other
          ? `${other.package.title} uses that name`
          : 'entities have that already';
        throw new Error(`The component "${name}" cannot be entity.${property}, as ${owner}.`);
      }
      type.hooks = hooks;
    },
    async attach(entity, name, data = {}) {
      const type = runtime.types.get(name);
      if (!type?.hooks) throw new Error(`No package of this game adds the component "${name}".`);
      const checkIsFree = () => {
        if (!runtime.added.get(entity)?.has(name)) return;
        throw new Error(`"${entity.name}" has the component "${name}" already.`);
      };
      checkIsFree();
      if (data.enabled === false) return null;
      let isDestroyed = false;
      const onDestroy = () => (isDestroyed = true);
      entity.once('destroy', onDestroy);
      try {
        const values = await readValues(app, type.fields, data);
        if (isDestroyed) return null;
        checkIsFree(); // someone else may have added it while the files loaded
        return addComponent(runtime, entity, type, values);
      } finally {
        entity.off('destroy', onDestroy);
      }
    },
    detach: (entity, name) => removeComponent(runtime, entity, name),
    onEntities: (listener) => void item.listeners.push(listener),
    loadPrefab,
    async addPrefab(prefab, options) {
      // It would start physics, which has to come after all packages.
      if (!app.physics) throw new Error('Prefabs can only be added after setup.');
      return addPrefab(app, prefab, options);
    },
    loadScene: loadSceneFile,
    async addScene(scene, { prepare } = {}) {
      if (!app.physics) throw new Error('Scenes can only be added after setup.');
      const path = pathOf(scene);
      return trackScene(app, path, buildScene(app, scene, path, prepare));
    },
    findScene: (path) =>
      [...runtime.scenes].reverse().find((scene) => scene.path === path)?.loading ?? null,
    onLoadScene: (listener) => void item.providers.push(listener),
    showLoading: (path) => showSceneLoading(app, settings.loadingScreen, path),
    assetUrl(path) {
      const parts = ['__packages', item.name, 'assets', ...path.split('/')];
      const url = import.meta.env.BASE_URL + parts.map(encodeURIComponent).join('/');
      return new URL(url, document.baseURI).href; // so that modules and workers can use it too
    },
  };
}

/**
 * Adds the components of packages to new entities, before their scripts start. All of those of one
 * package come before those of the next, which can use them.
 * @param {Application} app
 * @param {object[]} objects - From a scene or prefab.
 * @param {Map<string, Entity>} entities - By the ids of their objects.
 */
export async function addPackageComponents(app, objects, entities) {
  const runtime = runtimeOf(app);
  const found = objects.flatMap(({ id, components }) =>
    components.flatMap((data) => {
      const type = isPackageType(app, data.type) && usableType(runtime, data.type);
      return type && data.enabled !== false ? [{ entity: entities.get(id), type, data }] : [];
    }),
  );
  if (found.length === 0) return;
  // The files of all of them load at the same time.
  const loaded = await Promise.all(
    found.map(async (item) => ({ ...item, values: await loadValues(app, item, entities) })),
  );
  for (const about of runtime.packages.values()) {
    for (const { entity, type, values } of loaded) {
      if (type.package === about && values) tryToAdd(runtime, entity, type, values);
    }
  }
}

/**
 * Tells the packages that a scene or prefab is there, before its scripts start.
 * @param {Application} app
 * @param {NewEntities} added
 */
export function reportEntities(app, added) {
  app.fire('entities:add', added); // the editor wants to know too
  const runtime = runtimeOf(app);
  const entries = [];
  for (const item of runtime.packages.values()) {
    for (const listener of item.listeners) {
      attempt(`${item.title} could not handle a new ${added.kind}:`, () => {
        const cleanup = listener({ ...added });
        if (typeof cleanup === 'function') entries.push({ item, cleanup });
        else if (typeof cleanup?.then === 'function') {
          throw new Error('What onEntities calls has to return right away, not a promise.');
        }
      });
    }
  }
  if (entries.length === 0) return;
  for (const entry of entries) runtime.cleanups.add(entry);
  added.root.once('destroy', () => {
    for (const entry of entries.reverse()) cleanUp(runtime, entry);
  });
}

/**
 * Remembers a scene until it is destroyed, for `findScene`.
 * @param {Application} app
 * @param {string | null} path
 * @param {Promise<Entity>} loading
 */
export function trackScene(app, path, loading) {
  if (path === null) return loading;
  const { scenes } = runtimeOf(app);
  const scene = { path, loading };
  const forget = () => scenes.delete(scene);
  scenes.add(scene);
  loading.then((root) => (root.parent ? root.once('destroy', forget) : forget()), forget);
  return loading;
}

/** The scene that a package has for a path already, so that it is not loaded a second time. */
export function providedScene(app, path) {
  for (const { title, providers } of runtimeOf(app).packages.values()) {
    for (const provider of providers) {
      let scene;
      attempt(`${title} could not say if a scene is there:`, () => (scene = provider(path)));
      if (scene) return scene;
    }
  }
  return null;
}

/** Only once: the game can end before the scene is destroyed. */
function cleanUp(runtime, entry) {
  if (!runtime.cleanups.delete(entry)) return;
  attempt(`${entry.item.title} could not clean up:`, entry.cleanup);
}

/**
 * Applies a change that was made in Easel while the game runs.
 * @param {object} [data] - The component as it is now. Left out if it was removed.
 */
export async function updatePackageComponent(app, entity, name, data, entities) {
  const runtime = runtimeOf(app);
  const type = usableType(runtime, name);
  if (!type) return;
  if (!data || data.enabled === false) {
    removeComponent(runtime, entity, name);
    return;
  }
  const values = await loadValues(app, { entity, type, data }, entities);
  if (!values) return;
  const added = runtime.added.get(entity)?.get(name);
  if (added?.hooks.update) {
    attempt(`${type.package.title} could not change "${name}" of "${entity.name}":`, () =>
      added.hooks.update(added.component, values),
    );
    return;
  }
  removeComponent(runtime, entity, name);
  tryToAdd(runtime, entity, type, values);
}

/** Undefined for a type that nothing in the game adds, which the console says once. */
function usableType(runtime, name) {
  const type = runtime.types.get(name);
  if (type?.hooks) return type;
  if (runtime.reported.has(name)) return undefined;
  runtime.reported.add(name);
  const [packageName] = name.split(':');
  const about = type?.package ?? runtime.packages.get(packageName);
  if (about?.failed) return undefined; // the console says that already
  const reason = about
    ? `${about.title} does not call game.addComponent('${name}', …) in its game/ folder`
    : `the package "${packageName}" is not in this game`;
  console.warn(`Components of the type "${name}" are left out, because ${reason}.`);
  return undefined;
}

function addComponent(runtime, entity, type, values) {
  const { hooks, property } = type;
  const component = hooks.add(entity, values);
  entity[property] = component;
  if (!runtime.added.has(entity)) {
    runtime.added.set(entity, new Map());
    entity.once('destroy', () => {
      for (const name of [...runtime.added.get(entity).keys()].reverse()) {
        removeComponent(runtime, entity, name);
      }
      runtime.added.delete(entity);
    });
  }
  runtime.added.get(entity).set(type.type, { type, hooks, component });
  return component;
}

/** One that fails is missing, and everything else goes on. */
function tryToAdd(runtime, entity, type, values) {
  attempt(`${type.package.title} could not add "${type.type}" to "${entity.name}":`, () =>
    addComponent(runtime, entity, type, values),
  );
}

function removeComponent(runtime, entity, name) {
  const components = runtime.added.get(entity);
  const added = components?.get(name);
  if (!added) return;
  components.delete(name);
  const { type, hooks, component } = added;
  if (entity[type.property] === component) delete entity[type.property];
  attempt(`${type.package.title} could not remove "${name}" from "${entity.name}":`, () =>
    hooks.remove?.(component),
  );
}

function attempt(message, action) {
  try {
    action();
  } catch (error) {
    console.error(message, error);
  }
}

// --- Values ---------------------------------------------------------------------------------------

/** The values of a component in a file. Null if one cannot be used, which the console says. */
async function loadValues(app, { entity, type, data }, entities) {
  try {
    const values = await readValues(app, type.fields, data, entities);
    const fields = type.fields.map((field) => [field.name, field]);
    reportUnset(entity, `the component "${type.type}"`, fields, values);
    return values;
  } catch (error) {
    console.error(`"${entity.name}" is without its component "${type.type}": ${error.message}`);
    return null;
  }
}

/** Fills in defaults, and replaces ids, paths and lists of numbers by what they stand for. */
async function readValues(app, fields, data, entities, parent = '') {
  const read = async (field) => {
    const names = [field.name, ...(field.was ?? [])];
    const name = names.find((other) => data[other] !== undefined);
    const value = name === undefined ? field.default : data[name];
    const place = parent + (name ?? field.name);
    if (!field.array) return readItem(app, field, value, entities, place);
    if (!Array.isArray(value)) throw new Error(`"${place}" has to be a list.`);
    return Promise.all(
      value.map((item, i) => readItem(app, field, item, entities, `${place}[${i}]`)),
    );
  };
  const values = await Promise.all(fields.map(read));
  return Object.fromEntries(fields.map(({ name }, i) => [name, values[i]]));
}

const VECTORS = { vec2: [Vec2, 2], vec3: [Vec3, 3], vec4: [Vec4, 4] };
const PLAIN = { boolean: 'true or false', number: 'a number', string: 'a text' };

async function readItem(app, field, value, entities, place) {
  const { type } = field;
  const check = (isRight, kind) => {
    if (!isRight) throw new Error(`"${place}" has to be ${kind}.`);
  };
  if (type in PLAIN) {
    check(typeof value === type, PLAIN[type]);
    return value;
  }
  if (type in VECTORS) {
    const [Vector, length] = VECTORS[type];
    if (value instanceof Vector) return value.clone();
    check(areNumbers(value) && value.length === length, `a list of ${length} numbers`);
    return new Vector(...value);
  }
  if (type === 'rgb' || type === 'rgba') {
    if (value instanceof Color) return value.clone();
    check(areNumbers(value) && [3, 4].includes(value.length), 'a list of 3 or 4 numbers');
    return new Color(...(type === 'rgb' ? value.slice(0, 3) : value));
  }
  if (value === null && type !== 'json') return null;
  switch (type) {
    case 'entity':
      if (value instanceof Entity) return value;
      check(typeof value === 'string', 'the id of an object, or null');
      if (value.endsWith('.prefab.json')) return prefabReference(app, value);
      return entities?.get(value) ?? app.getEntityFromIndex(value) ?? null;
    case 'asset':
      if (value instanceof Asset) return value;
      check(typeof value === 'string', 'the path of a file, or null');
      return (await projectAssets(app).loadAll([value])).get(value) ?? null;
    case 'curve': {
      if (value instanceof Curve || value instanceof CurveSet) return value.clone();
      check(Array.isArray(value?.keys), 'a curve such as { "type": 1, "keys": [0, 0, 1, 1] }');
      const curve = new (Array.isArray(value.keys[0]) ? CurveSet : Curve)(value.keys);
      curve.type = value.type;
      return curve;
    }
    default:
      check(value !== null && typeof value === 'object' && !Array.isArray(value), 'an object');
      return readValues(app, field.schema ?? [], value, entities, `${place}.`);
  }
}

function areNumbers(value) {
  return Array.isArray(value) && value.every((item) => typeof item === 'number');
}
