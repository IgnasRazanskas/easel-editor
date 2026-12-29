import {
  Asset,
  BLEND_NORMAL,
  Color,
  Curve,
  CurveSet,
  EMITTERSHAPE_SPHERE,
  Entity,
  FITTING_BOTH,
  FITTING_NONE,
  FITTING_SHRINK,
  FITTING_STRETCH,
  LIGHTFALLOFF_LINEAR,
  LIGHTSHAPE_DISK,
  LIGHTSHAPE_PUNCTUAL,
  LIGHTSHAPE_RECT,
  LIGHTSHAPE_SPHERE,
  ORIENTATION_HORIZONTAL,
  PROJECTION_ORTHOGRAPHIC,
  Quat,
  SCROLL_MODE_BOUNCE,
  SCROLL_MODE_CLAMP,
  SCROLL_MODE_INFINITE,
  Vec2,
  Vec3,
  Vec4,
} from 'playcanvas';
import { shadowTypes } from '../../projects/template/src/easel/lighting.js';
import { cameraData, lightData } from '../../projects/template/src/easel/load-scene.js';
import { particleOptions } from '../../projects/template/src/easel/particles.js';
import {
  buttonOptions,
  elementOptions,
  layoutGroupOptions,
  screenOptions,
  scrollViewOptions,
  uiDefaults,
} from '../../projects/template/src/easel/world-ui.js';
import { componentOf, ENGINE_NAMES } from './live-components.js';

/**
 * Reads the entities of a running game as objects of a scene file, with the values that they have now,
 * so the editor can show them like the ones that it saves.
 *
 * What an entity was made from says most of it. Only what the game has changed since is read from the
 * engine: the engine has other names, and sometimes other values, for what is in the file.
 *
 * @typedef {import('playcanvas').AppBase} Application
 * @typedef {object} Reading
 * @property {Application} app
 * @property {(name: string) => object | undefined} schemaOf - The attributes of a script, by its name.
 * @property {boolean} [isExact] - Without it, numbers are rounded to what people want to read.
 */

const SCRIPT_PREFIX = 'script:';
/** Shown instead of a file for meshes that a script made. */
export const MADE_BY_SCRIPT = 'script:mesh';

const NO_TRANSFORM = { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
/** Differences below this come from how the engine calculates. */
const TOLERANCE = 1e-5;

const rotation = new Quat();

/**
 * @param {Reading} reading
 * @param {Entity} entity
 * @param {string | null} parent - The id of the object that it is in.
 * @param {object} [source] - What it was made from, or null if a script made it.
 */
export function readObject(reading, entity, parent, source = null) {
  const tags = entity.tags.list();
  const isStatic = source?.static;
  return {
    id: entity.guid,
    name: String(entity.name || 'Untitled'),
    parent,
    ...(entity._enabled ? {} : { enabled: false }),
    ...(tags.length > 0 ? { tags: [...tags] } : {}),
    ...(isStatic === undefined ? {} : { static: isStatic }),
    components: readComponents(reading, entity, source),
  };
}

function readComponents(reading, entity, source) {
  const components = [readTransform(reading, entity, source)];
  const add = (type, before) => {
    const component = readComponent(reading, entity, type, before);
    if (component) components.push(component);
  };
  for (const component of source?.components ?? []) {
    if (component.type !== 'transform') add(component.type, component);
  }
  const known = new Set(components.map(({ type }) => type));
  for (const component of source?.components ?? []) known.add(component.type);
  for (const [type, name] of Object.entries(ENGINE_NAMES)) {
    if (entity.c[name] && !known.has(type)) add(type, null);
  }
  for (const script of entity.script?.scripts ?? []) {
    const type = SCRIPT_PREFIX + script.__scriptType.__name;
    if (!known.has(type)) add(type, null);
  }
  return components;
}

/** Where an object is, relative to the one it is in. */
export function readTransform({ isExact = false }, entity, source = null) {
  const before = { ...NO_TRANSFORM, ...(source && componentOf(source, 'transform')) };
  const { x, y, z } = entity.getLocalPosition();
  const position = [x, y, z];
  // The layout decides the place along an axis that an element is stretched on.
  const element = source && componentOf(source, 'element');
  const { anchor } = { ...uiDefaults.element, ...element };
  if (element && anchor[0] !== anchor[2]) position[0] = before.position[0];
  if (element && anchor[1] !== anchor[3]) position[1] = before.position[1];
  const angles = entity.getLocalEulerAngles();
  const scale = entity.getLocalScale();
  // The same rotation can be written in several ways.
  rotation.setFromEulerAngles(...before.rotation);
  const isTurned = 1 - Math.abs(rotation.dot(entity.getLocalRotation())) > 1e-9;
  const read = isExact ? (value) => value : tidy;
  return {
    type: 'transform',
    position: read(position),
    rotation: isTurned ? read([angles.x, angles.y, angles.z]) : before.rotation,
    scale: read([scale.x, scale.y, scale.z]),
  };
}

function readComponent(reading, entity, type, source) {
  if (type.startsWith(SCRIPT_PREFIX)) return readScript(reading, entity, type, source);
  if (type === 'rigidbody') return readBody(entity, source);
  if (!(type in ENGINE_NAMES)) return source; // of a package, or it only matters when a body is made
  const component = entity.c[ENGINE_NAMES[type]];
  if (!component) {
    // The game removed it, unless it never was there because its file is missing.
    return source && needsFile(reading.app, source) ? source : null;
  }
  const read = {
    ...(source ?? { type }),
    ...READERS[type]?.(reading, component, source ?? { type }, !source),
  };
  const isOn = source?.enabled !== false;
  if (component.enabled !== isOn || !source) read.enabled = component.enabled;
  return read;
}

/** Whether a component is not made because it has no file, or one that could not be loaded. */
function needsFile(app, { type, mesh, asset }) {
  if (!['mesh-renderer', 'sprite', 'gsplat'].includes(type)) return false;
  const path = mesh ?? asset ?? '';
  return !path.startsWith('builtin:') && !app.assets.find(path)?.resource;
}

/**
 * The fields of a component that are not as they would be when the game starts.
 * @param {object} component - Of the engine.
 * @param {object} expected - The settings that the engine got for it.
 * @param {Record<string, [string, ((value: any, component: object) => unknown)?]>} fields - Where the
 *   engine has the fields of the editor, and how to read them.
 * @param {boolean} isNew - Whether to read all of them, because nothing is known about it.
 */
function changesOf(component, expected, fields, isNew) {
  const changes = {};
  for (const [field, [name, read = plain]] of Object.entries(fields)) {
    const value = read(component[name], component);
    if (value === undefined) continue;
    if (isNew || !near(value, read(expected[name], expected))) changes[field] = value;
  }
  return changes;
}

const named = (names) => (value) => names.find(([, constant]) => constant === value)?.[0];
const lightShape = named([
  ['punctual', LIGHTSHAPE_PUNCTUAL],
  ['rect', LIGHTSHAPE_RECT],
  ['disk', LIGHTSHAPE_DISK],
  ['sphere', LIGHTSHAPE_SPHERE],
]);
const shadowType = named(Object.entries(shadowTypes));
const fitting = named([
  ['none', FITTING_NONE],
  ['stretch', FITTING_STRETCH],
  ['shrink', FITTING_SHRINK],
  ['both', FITTING_BOTH],
]);
const scrollMode = named([
  ['clamp', SCROLL_MODE_CLAMP],
  ['bounce', SCROLL_MODE_BOUNCE],
  ['infinite', SCROLL_MODE_INFINITE],
]);

const LIGHT = {
  lightType: ['type', (type) => (type === 'omni' ? 'point' : type)],
  color: ['color', rgb],
  intensity: ['intensity'],
  range: ['range'],
  falloff: ['falloffMode', (mode) => (mode === LIGHTFALLOFF_LINEAR ? 'linear' : 'inverseSquared')],
  innerConeAngle: ['innerConeAngle'],
  outerConeAngle: ['outerConeAngle'],
  shape: ['shape', lightShape],
  cookieIntensity: ['cookieIntensity'],
  castShadows: ['castShadows'],
  shadowType: ['shadowType', shadowType],
  shadowResolution: ['shadowResolution'],
  shadowBias: ['shadowBias'],
  normalOffsetBias: ['normalOffsetBias'],
  shadowDistance: ['shadowDistance'],
  numCascades: ['numCascades'],
  cascadeDistribution: ['cascadeDistribution'],
};

const CAMERA = {
  projection: [
    'projection',
    (value) => (value === PROJECTION_ORTHOGRAPHIC ? 'orthographic' : 'perspective'),
  ],
  fov: ['fov'],
  orthoHeight: ['orthoHeight'],
  near: ['nearClip'],
  far: ['farClip'],
  clearColor: ['clearColor'],
  clearColorBuffer: ['clearColorBuffer'],
  clearDepthBuffer: ['clearDepthBuffer'],
  clearStencilBuffer: ['clearStencilBuffer'],
  rect: ['rect'],
  priority: ['priority'],
  frustumCulling: ['frustumCulling'],
};

const rgba = (color) => [...rgb(color), tidy(color.a ?? color[3])];
const ELEMENT = {
  anchor: ['anchor'],
  pivot: ['pivot'],
  color: ['color', (color, { opacity }) => (color ? [...rgb(color), tidy(opacity)] : undefined)],
  useInput: ['useInput'],
};
const GRADIENT = { gradient: ['gradient'], gradientColor: ['gradientColor', rgba] };
const IMAGE = {
  mask: ['mask'],
  cornerRadius: ['cornerRadius'],
  borderWidth: ['borderWidth'],
  borderColor: ['borderColor', rgba],
  ...GRADIENT,
};
const TEXT = {
  text: ['text', (text, { key }) => (key ? undefined : text)],
  key: ['key', (key) => key || ''],
  // With Auto Size, the other one is what fits now.
  fontSize: ['fontSize', (size, text) => (text.autoFitHeight ? text.maxFontSize : size)],
  lineHeight: ['lineHeight'],
  letterSpacing: ['letterSpacing'],
  alignment: ['alignment'],
  wrapLines: ['wrapLines'],
  autoSize: ['autoFitHeight'],
  minFontSize: ['minFontSize'],
  maxLines: ['maxLines', (lines) => Math.max(lines, 0)],
  outlineColor: ['outlineColor', rgba],
  outlineThickness: ['outlineThickness'],
  shadowColor: ['shadowColor', rgba],
  shadowOffset: ['shadowOffset'],
  shadowSoftness: ['shadowSoftness'],
  ...GRADIENT,
};

const SCREEN = { resolution: ['resolution'], priority: ['priority'] };
const OVERLAY = {
  // The other one is that of the window.
  resolution: ['referenceResolution'],
  scaleBlend: ['scaleBlend'],
  priority: ['priority'],
};

const LAYOUT = {
  orientation: [
    'orientation',
    (value) => (value === ORIENTATION_HORIZONTAL ? 'horizontal' : 'vertical'),
  ],
  reverseX: ['reverseX'],
  reverseY: ['reverseY'],
  alignment: ['alignment'],
  padding: ['padding'],
  spacing: ['spacing'],
  widthFitting: ['widthFitting', fitting],
  heightFitting: ['heightFitting', fitting],
  wrap: ['wrap'],
};

const BUTTON = {
  active: ['active'],
  hitPadding: ['hitPadding'],
  hoverTint: ['hoverTint'],
  pressedTint: ['pressedTint'],
  inactiveTint: ['inactiveTint'],
  fadeDuration: ['fadeDuration'],
};

const SCROLL = {
  horizontal: ['horizontal'],
  vertical: ['vertical'],
  scrollMode: ['scrollMode', scrollMode],
  bounceAmount: ['bounceAmount'],
  friction: ['friction'],
  dragThreshold: ['dragThreshold'],
  useMouseWheel: ['useMouseWheel'],
  mouseWheelSensitivity: ['mouseWheelSensitivity'],
};

const PARTICLES = {
  numParticles: ['numParticles'],
  lifetime: ['lifetime'],
  rate: ['rate'],
  loop: ['loop'],
  localSpace: ['localSpace'],
  emitterShape: ['emitterShape', (shape) => (shape === EMITTERSHAPE_SPHERE ? 'sphere' : 'box')],
  emitterRadius: ['emitterRadius'],
  emitterExtents: ['emitterExtents'],
  initialVelocity: ['initialVelocity'],
  blend: ['blendType', (blend) => (blend === BLEND_NORMAL ? 'normal' : 'additive')],
  intensity: ['intensity'],
};

/**
 * What the game changed in the components of the engine, by what the editor calls them. Of new ones, all
 * that the editor knows.
 */
const READERS = {
  light: ({ app }, light, source, isNew) => ({
    ...changesOf(light, lightData(app, source), LIGHT, isNew),
    ...layersOf(app, light, source),
  }),
  camera: ({ app }, camera, source, isNew) => ({
    ...changesOf(camera, cameraData(app, source), CAMERA, isNew),
    ...layersOf(app, camera, source, ENGINE_LAYERS),
  }),
  'mesh-renderer': ({ app }, render, source, isNew) => ({
    ...changesOf(
      render,
      {
        castShadows: source.castShadows !== false,
        receiveShadows: source.receiveShadows !== false,
      },
      { castShadows: ['castShadows'], receiveShadows: ['receiveShadows'] },
      isNew,
    ),
    mesh: meshOf(app, render, source),
    ...materialsOf(app, render, source),
    ...layersOf(app, render, source),
  }),
  anim: (_reading, anim, source, isNew) =>
    changesOf(anim, { speed: source.speed ?? 1 }, { speed: ['speed'] }, isNew),
  sprite: ({ app }, sprite, source, isNew) => {
    const { color = [1, 1, 1, 1], width = 1, height = 1, flipX = false, flipY = false } = source;
    const expected = { color, opacity: color[3], width, height, flipX, flipY };
    const fields = {
      color: ELEMENT.color,
      width: ['width'],
      height: ['height'],
      flipX: ['flipX'],
      flipY: ['flipY'],
    };
    return {
      ...changesOf(sprite, expected, fields, isNew),
      ...(isNew ? { asset: nameOf(app, sprite.spriteAsset) } : {}),
      ...layersOf(app, sprite, source),
    };
  },
  'particle-system': ({ app }, particles, source, isNew) => ({
    ...changesOf(particles, particleOptions(source), PARTICLES, isNew),
    ...layersOf(app, particles, source),
  }),
  gsplat: ({ app }, gsplat, source, isNew) => ({
    ...changesOf(
      gsplat,
      { castShadows: source.castShadows === true },
      { castShadows: ['castShadows'] },
      isNew,
    ),
    ...(isNew ? { asset: nameOf(app, gsplat.asset) } : {}),
    ...layersOf(app, gsplat, source),
  }),
  sound: (_reading, sound, source) => {
    const slots = {};
    let isChanged = false;
    for (const [name, slot] of Object.entries(source.slots ?? {})) {
      const playing = sound.slot(name);
      const { volume = 1, pitch = 1, loop = false } = slot;
      const fields = { volume: ['volume'], pitch: ['pitch'], loop: ['loop'] };
      const changes = playing ? changesOf(playing, { volume, pitch, loop }, fields, false) : {};
      if (Object.keys(changes).length > 0) isChanged = true;
      slots[name] = { ...slot, ...changes };
    }
    return isChanged ? { slots } : {};
  },
  screen: (_reading, screen, source, isNew) => {
    const space = screen.screenSpace ? 'overlay' : 'world';
    const fields = screen.screenSpace ? OVERLAY : SCREEN;
    return {
      ...changesOf(screen, screenOptions({ ...source, space }), fields, isNew),
      ...(space === (source.space ?? uiDefaults.screen.space) ? {} : { space }),
    };
  },
  element: ({ app }, element, source, isNew) => {
    const kind = isNew ? element.type : (source.kind ?? uiDefaults.element.kind);
    const expected = elementOptions({ ...source, kind });
    // The engine calculates the size along the axes that the element is stretched on.
    const { x, y, z, w } = element.anchor;
    const [isWide, isHigh] = [!near(x, z), !near(y, w)];
    const changes = changesOf(
      element,
      // A button turns it on, which is not a change by the game.
      { ...expected, useInput: element.useInput },
      {
        ...ELEMENT,
        ...(isWide ? {} : { width: ['width'] }),
        ...(isHigh ? {} : { height: ['height'] }),
        ...(kind === 'image' ? IMAGE : {}),
        ...(kind === 'text' ? TEXT : {}),
      },
      isNew,
    );
    if (isNew) {
      changes.kind = kind;
      const file = nameOf(app, element.textureAsset ?? element.spriteAsset ?? element.fontAsset);
      if (file) changes[kind === 'text' ? 'font' : 'image'] = file;
    }
    if (isWide || isHigh) {
      const before = source.margin ?? uiDefaults.element.margin;
      const { left, bottom, right, top } = element;
      const margin = [left, bottom, right, top].map((side, i) =>
        (i % 2 === 0 ? isWide : isHigh) ? tidy(side) : before[i],
      );
      if (!near(margin, before)) changes.margin = margin;
    }
    return changes;
  },
  'layout-group': (_reading, group, source, isNew) =>
    changesOf(group, layoutGroupOptions(source), LAYOUT, isNew),
  button: ({ app }, button, source, isNew) => {
    const { entity } = button;
    const expected = buttonOptions(entity, source, idsOf(app));
    const image = button.imageEntity;
    return {
      ...changesOf(button, expected, BUTTON, isNew),
      ...(image && image !== expected.imageEntity
        ? { imageEntity: image === entity ? null : image.guid }
        : {}),
    };
  },
  'scroll-view': ({ app }, view, source, isNew) => {
    const expected = scrollViewOptions(view.entity, source, idsOf(app));
    return changesOf(view, expected, SCROLL, isNew);
  },
};

/** Finds entities like the maps that components are made with. */
function idsOf(app) {
  return { get: (id) => (id ? app.getEntityFromIndex(id) : undefined) };
}

/** The names of the layers, if they are others than at the start. */
function layersOf(app, { layers = [] }, source, ignored = []) {
  const names = [];
  for (const layer of app.scene.layers.layerList) {
    if (layers.includes(layer.id) && !names.includes(layer.name)) names.push(layer.name);
  }
  const before = source.layers ?? ['World'];
  const known = before.filter((name) => app.scene.layers.getLayerByName(name));
  const now = names.filter((name) => !ignored.includes(name) || before.includes(name));
  const isSame = now.length === new Set(known).size && now.every((name) => known.includes(name));
  return isSame ? {} : { layers: now };
}

/** Cameras always have these. */
const ENGINE_LAYERS = ['Depth', 'Skybox', 'Immediate', 'UI'];

const MESHES = {
  box: 'builtin:cube',
  sphere: 'builtin:sphere',
  capsule: 'builtin:capsule',
  cylinder: 'builtin:cylinder',
  cone: 'builtin:cone',
  plane: 'builtin:plane',
  torus: 'builtin:torus',
};

function meshOf(app, render, source) {
  const mesh = render.type === 'asset' ? nameOf(app, render.asset) : MESHES[render.type];
  return mesh ?? source.mesh ?? MADE_BY_SCRIPT;
}

/** The files of the materials, if the game gave it others. Those that a script made have no file. */
function materialsOf(app, render, { materials: before = [] }) {
  const parts = render.meshInstances ?? [];
  const isPlain = (material) => !material || material === render.system.defaultMaterial;
  let isChanged = false;
  const materials = parts.map(({ material }, i) => {
    const path = before[i] ?? null;
    const known = path === null ? null : app.assets.find(path)?.resource;
    if (path === null ? isPlain(material) : !known || known === material) return path;
    const file = app.assets.find(material?.name ?? '');
    const found =
      file?.resource === material
        ? file
        : app.assets.filter(
            ({ type, resource }) => type === 'material' && resource === material,
          )[0];
    if (path === null && !found) return null; // there is nothing to show
    isChanged = true;
    return found?.name ?? null;
  });
  if (!isChanged) return {};
  while (materials.length > 0 && materials.at(-1) === null) materials.pop();
  return { materials };
}

function nameOf(app, asset) {
  const found = asset instanceof Asset ? asset : app.assets.get(asset);
  return found?.name ?? null;
}

/** Everything else about a body only counts when it is made. */
function readBody(entity, source) {
  const body = entity.physics?.body;
  if (!body?.isDynamic() || !source) return source;
  const { linearDamping = 0, angularDamping = 0, gravityScale = 1 } = source;
  const now = {
    linearDamping: tidy(body.linearDamping()),
    angularDamping: tidy(body.angularDamping()),
    gravityScale: tidy(body.gravityScale()),
  };
  const before = { linearDamping, angularDamping, gravityScale };
  const changes = Object.entries(now).filter(([key, value]) => !near(value, before[key]));
  return { ...source, ...Object.fromEntries(changes) };
}

function readScript({ app, schemaOf }, entity, type, source) {
  const name = type.slice(SCRIPT_PREFIX.length);
  const script = entity.script?.get(name);
  // Scripts that are not in the game stay as they are in the file.
  if (!script) return source && !app.scripts.has(name) ? source : null;
  const before = source?.attributes ?? {};
  const attributes = { ...before };
  // Until it starts, a script has not read them.
  if (!script.__attributesRaw) {
    for (const [key, field] of Object.entries(schemaOf(name) ?? {})) {
      const value = readAttribute(field, script[key]);
      if (value === undefined) continue;
      if (!near(value, before[key] === undefined ? field.default : before[key])) {
        attributes[key] = value;
      }
    }
  }
  return { ...(source ?? { type }), enabled: script._enabled !== false, attributes };
}

/** The value of an attribute as in a file, or undefined if it cannot be in one. */
function readAttribute(field, value) {
  if (value === undefined) return undefined;
  if (field.array) {
    if (!Array.isArray(value)) return value === null ? [] : undefined;
    const items = value.map((item) => readValue(field, item));
    return items.includes(undefined) ? undefined : items;
  }
  return readValue(field, value);
}

function readValue(field, value) {
  switch (field.type) {
    case 'number':
      return Number.isFinite(value) ? tidy(value) : undefined;
    case 'string':
      return typeof value === 'string' ? value : undefined;
    case 'boolean':
      return typeof value === 'boolean' ? value : undefined;
    case 'entity':
      if (value === null) return null;
      return value instanceof Entity ? (value.prefab ?? value.guid) : undefined;
    case 'asset':
      if (value === null) return null;
      return value instanceof Asset ? value.name : undefined;
    case 'rgb':
      return value instanceof Color ? rgb(value) : undefined;
    case 'curve':
      return readCurve(value);
    case 'json': {
      if (typeof value !== 'object' || value === null) return undefined;
      const group = {};
      for (const child of field.schema ?? []) {
        const read = readAttribute(child, value[child.name]);
        if (read !== undefined) group[child.name] = read;
      }
      return group;
    }
    default: {
      const read = plain(value);
      return Array.isArray(read) ? read : undefined;
    }
  }
}

function readCurve(value) {
  if (value === null) return null;
  const keysOf = (curve) => curve.keys.flatMap(([time, number]) => [tidy(time), tidy(number)]);
  if (value instanceof Curve) return { type: value.type, keys: keysOf(value) };
  if (value instanceof CurveSet) return { type: value.type, keys: value.curves.map(keysOf) };
  return undefined;
}

/** What JSON calls the values of the engine. */
function plain(value) {
  if (value instanceof Color) return tidy([value.r, value.g, value.b, value.a]);
  if (value instanceof Vec4) return tidy([value.x, value.y, value.z, value.w]);
  if (value instanceof Vec3) return tidy([value.x, value.y, value.z]);
  if (value instanceof Vec2) return tidy([value.x, value.y]);
  if (typeof value === 'number' || Array.isArray(value)) return tidy(value);
  return typeof value === 'object' ? undefined : value;
}

function rgb(color) {
  if (Array.isArray(color)) return tidy(color.slice(0, 3));
  return color ? tidy([color.r, color.g, color.b]) : undefined;
}

/** Numbers without the noise that calculating gives them, such as 0.30000001192092896. */
function tidy(value) {
  if (Array.isArray(value)) return value.map(tidy);
  if (typeof value !== 'number') return value;
  // JSON has no number for a mistake such as 0 / 0.
  if (!Number.isFinite(value) || Math.abs(value) < 1e-6) return 0;
  return Number(value.toPrecision(7));
}

/** Whether values in the form of JSON are the same, apart from rounding. */
function near(a, b) {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) <= TOLERANCE * Math.max(1, Math.abs(a), Math.abs(b));
  }
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((item, i) => near(item, b[i]));
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => near(a[key], b[key]));
}
