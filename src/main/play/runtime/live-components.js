import { Color, Entity, ScriptType, Vec2, Vec4 } from 'playcanvas';
import { applyCookie } from '../../projects/template/src/easel/lighting.js';
import {
  addFileComponent,
  addScript,
  applyPostProcessing,
  cameraData,
  layerIds,
  lightData,
  loadAssets,
  textureLoader,
} from '../../projects/template/src/easel/load-scene.js';
import {
  isPackageType,
  updatePackageComponent,
} from '../../projects/template/src/easel/package-runtime.js';
import { setShape } from '../../projects/template/src/easel/ui-shapes.js';
import {
  addControls,
  addElement,
  addScreen,
  bindElementAsset,
  buttonOptions,
  elementFile,
  elementOptions,
  layoutGroupOptions,
  screenOptions,
  scrollViewOptions,
  uiDefaults,
} from '../../projects/template/src/easel/world-ui.js';

/**
 * Changes the components of an entity that is running, for `live.js`.
 *
 * @typedef {object} Context
 * @property {import('playcanvas').AppBase} app
 * @property {object} scene - The scene as it is in the editor now.
 * @property {Map<string, import('playcanvas').Asset>} files - The files that changed components use.
 * @property {object} [maps] - The baked light of the scene.
 * @property {Map<string, Entity>} entities - By the ids of their objects.
 */

const SCRIPT_PREFIX = 'script:';

/** What the engine calls the components. The others belong to the physics or to packages. */
export const ENGINE_NAMES = {
  screen: 'screen',
  element: 'element',
  light: 'light',
  camera: 'camera',
  'layout-group': 'layoutgroup',
  button: 'button',
  'scroll-view': 'scrollview',
  'mesh-renderer': 'render',
  anim: 'anim',
  sprite: 'sprite',
  'particle-system': 'particlesystem',
  gsplat: 'gsplat',
  sound: 'sound',
  'audio-listener': 'audiolistener',
};

/** The fields of an element that say where it is. They depend on each other. */
const PLACE = ['anchor', 'pivot', 'width', 'height', 'left', 'right', 'bottom', 'top'];

export function same(a, b) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

export function without(object, ...keys) {
  return Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));
}

export function componentOf(object, type) {
  return object.components.find((component) => component.type === type);
}

/**
 * @param {Context} context
 * @param {Entity} entity
 * @param {object} before - The object as it was in the editor.
 * @param {object} after - The object as it is now.
 */
export async function updateComponents(context, entity, before, after) {
  const all = [...before.components, ...after.components].map(({ type }) => type);
  // Controls come after the element they are for.
  const changed = [...new Set(['screen', 'element', ...all])].filter(
    (type) => !same(componentOf(before, type), componentOf(after, type)),
  );
  for (const type of changed) {
    const from = componentOf(before, type);
    const to = componentOf(after, type);
    if (type.startsWith(SCRIPT_PREFIX)) {
      await updateScript(context, entity, type.slice(SCRIPT_PREFIX.length), from, to);
    } else if (type in ENGINE_NAMES) await updateComponent(context, entity, from, to);
    else if (isPackageType(context.app, type)) {
      await updatePackageComponent(context.app, entity, type, to, context.entities);
    }
  }
  if (entity.element && changed.some((type) => ['element', 'button', 'scroll-view'].includes(type)))
    entity.element.useInput = needsInput(context.scene, after);
  if (changed.includes('element')) {
    const [from, to] = [before, after].map((object) => {
      const element = componentOf(object, 'element');
      const options = element ? elementOptions(element) : {};
      return PLACE.map((key) => options[key]);
    });
    if (!same(from, to)) placeElement(context, entity, after);
  }
  orderScripts(entity, before, after);
}

async function updateComponent(context, entity, from, to) {
  const { type } = to ?? from;
  const name = ENGINE_NAMES[type];
  if (from && to && entity[name]) {
    const isOnlySwitched =
      type !== 'scroll-view' && same(without(from, 'enabled'), without(to, 'enabled'));
    if (isOnlySwitched || (await UPDATES[type]?.(context, entity, from, to))) {
      const enabled = to.enabled !== false;
      if ((from.enabled !== false) !== enabled) entity[name].enabled = enabled;
      return;
    }
  }
  if (entity[name]) entity.removeComponent(name);
  if (to) await addComponent(context, entity, to);
  if (type !== 'mesh-renderer') return;
  // Animations found the mesh that was here before.
  for (let node = entity; node; node = node.parent) node.anim?.rebind();
}

async function addComponent({ app, files, entities, maps }, entity, data) {
  switch (data.type) {
    case 'light':
      entity.addComponent('light', lightData(app, data));
      return applyCookie(entity.light, data, textureLoader(app));
    case 'camera':
      entity.addComponent('camera', cameraData(app, data));
      return applyPostProcessing(entity.camera, data, files);
    case 'screen':
      return addScreen(entity, data);
    case 'element':
      return bindElementAsset(addElement(entity, data), data, files.get(elementFile(data)));
    case 'button':
    case 'layout-group':
    case 'scroll-view':
      return addControls(entity, [data], entities);
    default:
      addFileComponent(app, entity, data, files, entities, maps);
  }
}

/**
 * How to change components without replacing them, by their type, so what scripts know about them
 * stays valid. They return false where that is not possible.
 */
const UPDATES = {
  light: async ({ app }, { light }, from, to) => {
    assignChanges(light, lightData(app, from), lightData(app, to));
    await applyCookie(light, to, textureLoader(app));
    return true;
  },
  camera: ({ app, files }, { camera }, from, to) => {
    assignChanges(camera, cameraData(app, from), cameraData(app, to));
    if (from.postProcessing !== to.postProcessing) {
      camera.postProcessing.use(files.get(to.postProcessing)?.resource ?? null);
    }
    return true;
  },
  'mesh-renderer': ({ app, files }, { render }, from, to) => {
    const rest = (data) =>
      without(data, 'enabled', 'castShadows', 'receiveShadows', 'layers', 'materials');
    // Meshes that are drawn together have to be put together again.
    if (render.batchGroupId >= 0 || to.lightmapped === true) return false;
    if (!same(rest(from), rest(to))) return false;
    const options = (data) => ({
      castShadows: data.castShadows !== false,
      receiveShadows: data.receiveShadows !== false,
      layers: layerIds(app, data),
    });
    assignChanges(render, options(from), options(to));
    const [before, after] = [from.materials ?? [], to.materials ?? []];
    render.meshInstances?.forEach((part, i) => {
      // A script can have changed the others.
      if ((before[i] ?? null) === (after[i] ?? null)) return;
      part.material = files.get(after[i])?.resource ?? render.system.defaultMaterial;
    });
    return true;
  },
  anim: (_context, { anim }, from, to) => {
    if (!same(without(from, 'speed', 'enabled'), without(to, 'speed', 'enabled'))) return false;
    anim.speed = to.speed ?? 1;
    return true;
  },
  sound: (_context, { sound }, from, to) => {
    const rest = ({ positional = false, slots = {} }) => [
      positional,
      ...Object.entries(slots).map(([name, slot]) => [
        name,
        without(slot, 'volume', 'pitch', 'loop'),
      ]),
    ];
    if (!same(rest(from), rest(to))) return false;
    for (const [name, slot] of Object.entries(to.slots ?? {})) {
      const { volume = 1, pitch = 1, loop = false } = slot;
      const playing = sound.slot(name);
      if (playing && !same(from.slots[name], slot)) Object.assign(playing, { volume, pitch, loop });
    }
    return true;
  },
  screen: (_context, { screen }, from, to) => {
    const options = (data) => vectors(without(screenOptions(data), 'enabled'));
    assignChanges(screen, options(from), options(to));
    return true;
  },
  element: ({ files }, { element }, from, to) => {
    const kind = (data) => data.kind ?? uiDefaults.element.kind;
    if (kind(from) !== kind(to)) return false;
    const file = (data) => [elementFile(data), data.spriteFrame, data.text, data.key];
    const isRebound = !same(file(from), file(to));
    if (isRebound) {
      if (element.type === 'text') element.fontAsset = null;
      if (element.type === 'image') element.textureAsset = element.spriteAsset = null;
    }
    const options = (data) => {
      const { color, ...rest } = without(elementOptions(data), 'useInput', ...PLACE);
      return { ...rest, color: new Color(...color) };
    };
    assignChanges(element, options(from), options(to));
    // The other colors follow what the game does to this one, but not what the user does.
    if (!same(from.color, to.color)) setShape(element, options(to));
    if (isRebound) bindElementAsset(element, to, files.get(elementFile(to)));
    return true;
  },
  'layout-group': (_context, { layoutgroup }, from, to) => {
    const options = ({ type: _type, ...data }) => vectors(layoutGroupOptions(data));
    assignChanges(layoutgroup, options(from), options(to));
    return true;
  },
  button: ({ entities }, entity, from, to) => {
    const options = ({ type: _type, ...data }) => buttonOptions(entity, data, entities);
    assignChanges(entity.button, options(from), options(to));
    return true;
  },
  'scroll-view': ({ entities }, entity, from, to) => {
    const options = ({ type: _type, ...data }) => scrollViewOptions(entity, data, entities);
    const settings = options(to);
    assignChanges(entity.scrollview, options(from), settings);
    const content = settings.contentEntity?.element;
    if (settings.enabled && content) content.useInput = true;
    return true;
  },
};

/** Sets the fields that changed. The game can have changed the others itself. */
function assignChanges(target, from, to) {
  for (const [key, value] of Object.entries(to)) {
    const isEntity = value instanceof Entity || from[key] instanceof Entity;
    if (isEntity ? from[key] !== value : !same(from[key], value)) target[key] = value;
  }
}

/** Some setters of the engine do not take arrays, though components can be created with them. */
function vectors(options) {
  const convert = (value) =>
    Array.isArray(value) ? new (value.length === 2 ? Vec2 : Vec4)(...value) : value;
  return Object.fromEntries(Object.entries(options).map(([key, value]) => [key, convert(value)]));
}

/** Buttons and Scroll Views turn on the input of the elements they are for. */
function needsInput(scene, { id, components }) {
  const isOn = ({ type, enabled }, wanted) => type === wanted && enabled !== false;
  return (
    components.some(
      (component) =>
        (component.type === 'element' && component.useInput === true) ||
        isOn(component, 'button') ||
        isOn(component, 'scroll-view'),
    ) ||
    scene.objects.some((object) =>
      object.components.some((other) => isOn(other, 'scroll-view') && other.content === id),
    )
  );
}

/**
 * Puts an element where its object says. The engine changes the position and size together, so they
 * are all set again, in the order in which a new element gets them.
 */
export function placeElement({ app }, entity, object) {
  const data = componentOf(object, 'element');
  const { element, parent } = entity;
  if (!element || !data) return;
  const options = elementOptions(data);
  const isSide = (key) => ['left', 'right', 'bottom', 'top'].includes(key);
  for (const key of PLACE) if (!isSide(key)) element[key] = options[key];
  entity.setLocalPosition(...(componentOf(object, 'transform')?.position ?? [0, 0, 0]));
  for (const key of PLACE) if (isSide(key) && key in options) element[key] = options[key];
  // A layout decides itself where its children are.
  if (parent?.layoutgroup) app.systems.layoutgroup.scheduleReflow(parent.layoutgroup);
}

async function updateScript({ app, scene }, entity, name, from, to) {
  if (!to) {
    entity.script?.destroy(name);
    return;
  }
  const fields = Object.entries(scene.scripts?.[name]?.attributes ?? {});
  if (!from) return addScript(app, entity, name, to, fields);
  const script = entity.script?.get(name);
  if (!script) return; // the game removed it, or its file is not part of the game
  const values = {};
  for (const [key, field] of fields) {
    const value = to.attributes?.[key];
    if (same(from.attributes?.[key], value)) continue;
    // A value that is not in the file is the default.
    const next = value === undefined ? field.default : value;
    if (next !== undefined) values[key] = next;
  }
  setAttributes(entity, name, script, await loadAssets(app, fields, values));
  if (!same(from.enabled, to.enabled)) script.enabled = to.enabled !== false;
}

/** Scripts hear about new values like in the PlayCanvas editor: `this.on('attr:speed', …)`. */
function setAttributes(entity, name, script, values) {
  const keys = Object.keys(values);
  if (keys.length === 0) return;
  // The engine reads these once the entity is enabled for the first time.
  if (script.__attributesRaw) Object.assign(script.__attributesRaw, values);
  if (script instanceof ScriptType) {
    for (const key of keys) script[key] = values[key]; // converts it and fires the events
    return;
  }
  const old = keys.map((key) => {
    const value = script[key];
    return typeof value?.copy === 'function' ? value.clone() : value; // vectors change in place
  });
  // There is no public way to convert values as the engine does for a new script.
  const data = entity.script._attributeDataMap;
  const all = { ...data.get(name), ...values };
  data.set(name, values);
  entity.script.initializeAttributes(script);
  data.set(name, all);
  keys.forEach((key, i) => {
    script.fire('attr', key, script[key], old[i]);
    script.fire(`attr:${key}`, script[key], old[i]);
  });
}

/** Scripts run in the order they have in the Inspector. */
function orderScripts(entity, before, after) {
  const names = ({ components }) =>
    components.flatMap(({ type }) =>
      type.startsWith(SCRIPT_PREFIX) ? [type.slice(SCRIPT_PREFIX.length)] : [],
    );
  if (!entity.script || same(names(before), names(after))) return;
  const wanted = names(after).filter((name) => entity.script.has(name));
  wanted.forEach((name, i) => entity.script.move(name, i));
}
