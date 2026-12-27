import {
  AnimEvents,
  AnimStateGraph,
  Asset,
  BLEND_ADDITIVEALPHA,
  BLEND_MULTIPLICATIVE,
  BLEND_NONE,
  BLEND_NORMAL,
  CULLFACE_BACK,
  CULLFACE_NONE,
  CanvasFont,
  SPECOCC_AO,
  Sprite,
  SPRITE_RENDERMODE_SIMPLE,
  SPRITE_RENDERMODE_SLICED,
  SPRITE_RENDERMODE_TILED,
  StandardMaterial,
  TextureAtlas,
  Vec2,
  Vec4,
} from 'playcanvas';
import { readSprite } from './sprites.js';

/**
 * Loads the meshes, materials, images and animations of the Easel editor. `load-scene.js` needs
 * this file next to it.
 */

/** What the engine calls each kind of file. The first extension that fits counts. */
const ASSET_TYPES = {
  sprite: ['sprite.json'],
  font: ['ttf'],
  material: ['material.json'],
  animstategraph: ['animgraph.json'],
  render: ['mesh.glb'],
  animation: ['anim.glb'],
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

/** The images of a material, and what the engine calls them. */
const MAPS = {
  colorMap: 'diffuse',
  opacityMap: 'opacity',
  normalMap: 'normal',
  metalnessMap: 'metalness',
  glossMap: 'gloss',
  occlusionMap: 'ao',
  emissiveMap: 'emissive',
};

/** The images of a material that hold colors. The others hold data, such as directions. */
const COLOR_MAPS = ['colorMap', 'emissiveMap'];

/** The fields that say which channel of an image is used. */
const CHANNELS = {
  opacityMap: 'opacityChannel',
  metalnessMap: 'metalnessChannel',
  glossMap: 'glossChannel',
  occlusionMap: 'occlusionChannel',
};

const BLEND_TYPES = {
  opaque: BLEND_NONE,
  alpha: BLEND_NORMAL,
  additive: BLEND_ADDITIVEALPHA,
  multiply: BLEND_MULTIPLICATIVE,
};

const PREDICATES = {
  '==': 'EQUAL_TO',
  '!=': 'NOT_EQUAL_TO',
  '>': 'GREATER_THAN',
  '>=': 'GREATER_THAN_EQUAL_TO',
  '<': 'LESS_THAN',
  '<=': 'LESS_THAN_EQUAL_TO',
};

const PARAMETER_TYPES = {
  boolean: 'BOOLEAN',
  number: 'FLOAT',
  integer: 'INTEGER',
  trigger: 'TRIGGER',
};

const LAYER_MODES = { override: 'OVERWRITE', additive: 'ADDITIVE' };

const projects = new WeakMap();

/**
 * The files in the `public` folder, for an app. The same object every time.
 * @param {import('playcanvas').AppBase} app
 * @returns {ProjectAssets}
 */
export function projectAssets(app) {
  if (!projects.has(app)) projects.set(app, new ProjectAssets(app));
  return projects.get(app);
}

/**
 * Finds and loads files by their path below `public`, as assets of the engine. It also teaches
 * `app.assets` to load the files that only Easel has, such as `Metal.material.json`.
 */
export class ProjectAssets {
  /**
   * @param {import('playcanvas').AppBase} app
   * @param {object} [options]
   * @param {(path: string) => string} [options.urlOf] - The URL of a file below `public`.
   * @param {Record<string, object>} [options.textureSettings] - Settings of images by their path.
   *   Without them, they come from `texture-settings.json`.
   */
  constructor(app, { urlOf = publicUrl, textureSettings } = {}) {
    this.app = app;
    this.urlOf = urlOf;
    this.textureSettings = textureSettings ?? {};
    this.prepared = textureSettings ? Promise.resolve() : null;
    this.dataImages = new Set();
    this.extendHandler('font', (url) => createFont(app, url));
    this.extendHandler('sprite', async (url) => {
      const [file] = await Promise.all([fetchJson(url), this.prepare()]);
      const data = readSprite(file);
      this.useImage(data.texture, true);
      const image = await this.load(data.texture);
      return createSprite(this.app, data, image.resource);
    });
    this.extendHandler('material', (url) => this.createMaterial(url));
    this.extendHandler('animstategraph', async (url) => new AnimGraph(await fetchJson(url)));
    this.extendHandler('render', (url, asset) => this.loadPart('renders', url, asset));
    this.extendHandler('animation', (url, asset) => this.loadClip(url, asset));
  }

  /** Reads what the editor saved about all files, once: their tags, and settings of images. */
  prepare() {
    this.prepared ??= Promise.all([
      fetchOptional(this.urlOf('texture-settings.json')),
      fetchOptional(this.urlOf('asset-tags.json')),
    ]).then(([{ textures }, { tags }]) => {
      this.textureSettings = textures ?? {};
      for (const [path, list] of Object.entries(tags ?? {})) {
        if (Array.isArray(list)) this.find(path).tags.add(...list);
      }
    });
    return this.prepared;
  }

  /** The asset of a file, which may not be loaded yet. */
  find(path) {
    let asset = this.app.assets.find(path);
    if (!asset) {
      const type = assetTypeOf(path);
      const data = type === 'texture' ? this.textureData(path) : undefined;
      asset = new Asset(path, type, { url: this.urlOf(path) }, data);
      this.app.assets.add(asset);
    }
    return asset;
  }

  /** Loads a file, unless it is loaded already. */
  load(path) {
    const asset = this.find(path);
    if (asset.loaded && asset.resource) return Promise.resolve(asset);
    return new Promise((resolve, reject) => {
      const onLoad = () => {
        asset.off('error', onError);
        resolve(asset);
      };
      const onError = (reason) => {
        asset.off('load', onLoad);
        reject(new Error(`Could not load ${path}: ${reason?.message ?? reason}`));
      };
      asset.once('load', onLoad);
      asset.once('error', onError);
      // An asset counts as loaded after an error too, but the file may be there by now.
      this.app.assets.load(asset, { force: asset.loaded && !asset.loading });
    });
  }

  /**
   * Loads several files. One that is missing or broken is reported and left out.
   * @returns {Promise<Map<string, Asset>>} The assets by their path.
   */
  async loadAll(paths) {
    const unique = [...new Set(paths)].filter(Boolean);
    const loads = unique.map(async (path) => {
      try {
        return [[path, await this.load(path)]];
      } catch (error) {
        console.error(error.message);
        return [];
      }
    });
    return new Map((await Promise.all(loads)).flat());
  }

  /** Loads the images of a material. Returns their textures by the field they are in. */
  async loadTextures(material) {
    const fields = Object.keys(MAPS).filter((field) => material[field]);
    for (const field of fields) {
      const channel = material[CHANNELS[field]] ?? (field === 'opacityMap' ? 'a' : 'r');
      // The alpha channel is the same in an image with colors, so it leaves that choice to others.
      this.useImage(material[field], COLOR_MAPS.includes(field) || channel === 'a');
    }
    const assets = await this.loadAll(fields.map((field) => material[field]));
    const entries = fields.map((field) => [field, assets.get(material[field])?.resource]);
    return Object.fromEntries(entries.filter(([, texture]) => texture));
  }

  /** The settings of an image in the words of the engine. */
  textureData(path, isColor = false) {
    const {
      filter = 'trilinear',
      wrapU = 'repeat',
      wrapV = 'repeat',
      mipmaps = true,
      anisotropy = 1,
      srgb = 'auto',
    } = this.textureSettings[path] ?? {};
    const inside = filter === 'nearest' ? 'nearest' : 'linear';
    const between = filter === 'trilinear' ? 'linear' : 'nearest';
    return {
      minfilter: mipmaps ? `${inside}_mip_${between}` : inside,
      magfilter: inside,
      addressu: wrapU,
      addressv: wrapV,
      mipmaps,
      anisotropy,
      srgb: srgb === 'auto' ? isColor : srgb,
    };
  }

  /**
   * Finds out whether an image holds colors, for those that have no setting for it. An image that
   * is used for both counts as data, which the engine can also read colors from.
   */
  useImage(path, isColor) {
    if (!isColor) this.dataImages.add(path);
    const asset = this.find(path);
    const isPhoto = /\.(?:png|jpe?g|webp|avif)$/i.test(path);
    const { srgb } = this.textureData(path, isPhoto && !this.dataImages.has(path));
    if (asset.data.srgb === srgb) return;
    asset.data.srgb = srgb;
    if (!asset.resource) return;
    asset.resource.srgb = srgb;
    // The shaders that use it read it as what it was before.
    for (const material of this.materials()) material.clearVariants();
  }

  /** The materials that were loaded. */
  materials() {
    const assets = this.app.assets.filter(({ type }) => type === 'material');
    return assets.map(({ resource }) => resource).filter(Boolean);
  }

  /** Lets the engine load the files of Easel of one type, next to what it can load itself. */
  extendHandler(type, load) {
    const original = this.app.loader.getHandler(type);
    if (!original) return; // the app was made without it
    const isOurs = (url) => {
      const path = url?.split(/[?#]/)[0].toLowerCase();
      return ASSET_TYPES[type].some((extension) => path?.endsWith(`.${extension}`));
    };
    const handler = Object.create(original);
    handler.load = (url, callback, asset) => {
      if (!isOurs(url?.original)) return original.load(url, callback, asset);
      load(url.load, asset).then((resource) => callback(null, resource), callback);
    };
    handler.open = (url, data, asset) => (isOurs(url) ? data : original.open(url, data, asset));
    handler.patch = (asset, assets) => {
      if (!isOurs(asset.file?.url)) original.patch(asset, assets);
    };
    this.app.loader.addHandler(type, handler);
  }

  async createMaterial(url) {
    const [file] = await Promise.all([fetchJson(url), this.prepare()]);
    const material = new StandardMaterial();
    return applyMaterial(material, file, await this.loadTextures(file));
  }

  /** Meshes and clips are glTF files with one thing in them, which the engine can read. */
  async loadPart(kind, url, asset) {
    const container = await new Promise((resolve, reject) => {
      const done = (error, result) => (error ? reject(error) : resolve(result));
      const handler = this.app.loader.getHandler('container');
      handler.load({ load: url, original: url }, done, asset);
    });
    const { renders = [], materials = [], animations = [] } = container ?? {};
    // The engine lists every part as an asset of its own, but this file already is one.
    for (const part of [...renders, ...materials, ...animations]) this.app.assets.remove(part);
    const [part] = kind === 'renders' ? renders : animations;
    if (!part) throw new Error(kind === 'renders' ? 'it has no mesh' : 'it has no animation');
    return part.resource;
  }

  /** A clip, with the events that the editor saved for it. `animation.js` tells scripts about them. */
  async loadClip(url, asset) {
    this.animEvents ??= fetchOptional(this.urlOf('anim-events.json'));
    const [track, { clips }] = await Promise.all([
      this.loadPart('animations', url, asset),
      this.animEvents,
    ]);
    const events = clips?.[asset?.name];
    if (Array.isArray(events)) track.events = new AnimEvents(events.filter(isAnimEvent));
    return track;
  }
}

function isAnimEvent(event) {
  return typeof event?.name === 'string' && typeof event.time === 'number';
}

let nextFontId = 0;

/** Keep the face available for new glyphs until the registry unloads the generated asset. */
async function createFont(app, url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`status ${response.status}`);
  const family = 'EaselFont' + ++nextFontId;
  const face = await new FontFace(family, await response.arrayBuffer()).load();
  class ProjectFont extends CanvasFont {
    destroy() {
      document.fonts.delete(face);
      super.destroy();
    }
  }
  const font = new ProjectFont(app, {
    fontName: family,
    fontSize: 48,
    padding: 2,
    width: 1024,
    height: 1024,
  });
  document.fonts.add(face);
  try {
    font.createTextures(Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32)).join(''));
    return font;
  } catch (error) {
    font.destroy();
    throw error;
  }
}

/** The texture belongs to the project and can serve several sprites and image Elements. */
export function createSprite(app, { frames, pixelsPerUnit, mode }, texture) {
  const atlas = new TextureAtlas();
  atlas.texture = texture;
  atlas.frames = Object.fromEntries(
    frames.map(({ name, rect, pivot, border }) => {
      if (rect[0] + rect[2] > texture.width || rect[1] + rect[3] > texture.height) {
        throw new Error(`Frame "${name}" extends beyond the texture.`);
      }
      return [
        name,
        { rect: new Vec4(...rect), pivot: new Vec2(...pivot), border: new Vec4(...border) },
      ];
    }),
  );
  const modes = {
    simple: SPRITE_RENDERMODE_SIMPLE,
    sliced: SPRITE_RENDERMODE_SLICED,
    tiled: SPRITE_RENDERMODE_TILED,
  };
  return new Sprite(app.graphicsDevice, {
    atlas,
    pixelsPerUnit,
    renderMode: modes[mode],
    frameKeys: frames.map((frame) => frame.name),
  });
}

/** The state graph of the engine, with the clips that the states play. */
class AnimGraph extends AnimStateGraph {
  constructor({ parameters = {}, layers = [], ...base }) {
    const all = [{ ...base, name: 'Base' }, ...layers];
    super({
      parameters: Object.fromEntries(
        Object.entries(parameters).map(([name, { type, value }]) => [
          name,
          { name, type: PARAMETER_TYPES[type], value: value ?? startValue(type) },
        ]),
      ),
      layers: all.map(engineLayer),
    });
    /** Every clip, with its layer and the path of the state, or part of a state, that plays it. */
    this.clips = all.flatMap(({ name: layer, states = [] }) =>
      states.flatMap(({ name, clip = null, blend, speed = 1, loop = true }) => {
        const settings = { layer, speed, loop };
        if (!isBlended(blend)) return { ...settings, path: name, clip, isBlended: false };
        return blend.clips.map((part, i) => ({
          ...settings,
          path: `${name}.${blendName(name, i)}`,
          clip: part.clip ?? null,
          isBlended: true,
        }));
      }),
    );
  }
}

/** The engine ignores `moves`, which is for `animation.js`. */
function engineLayer({ name, weight = 1, mode, mask, states = [], start, transitions = [] }) {
  const first = { from: 'START', to: start ?? states[0]?.name, time: 0, priority: 0 };
  return {
    name,
    weight,
    blendType: LAYER_MODES[mode] ?? LAYER_MODES.override,
    moves: mask,
    states: [
      { name: 'START' },
      { name: 'ANY' },
      { name: 'END' },
      ...states.map(({ name, blend, speed = 1, loop = true }) => {
        const blendTree = isBlended(blend) ? engineBlendTree(name, blend) : undefined;
        return { name, speed, loop, blendTree };
      }),
    ],
    transitions: [
      ...(states.length > 0 ? [first] : []),
      ...transitions.map((transition, i) => engineTransition(transition, i)),
    ],
  };
}

/** A blend tree that has no clips yet is like a state without a clip. */
function isBlended(blend) {
  return blend?.clips?.length > 0;
}

/** The engine finds the clips of a layer by these names, so each needs its own. */
function blendName(state, index) {
  return `${state}/${index}`;
}

/** How its clips are mixed is up to `animation.js`. */
function engineBlendTree(state, { x, y, clips }) {
  return {
    type: '2D_CARTESIAN',
    parameters: [x ?? '', y ?? ''],
    children: clips.map((clip, i) => ({
      name: blendName(state, i),
      point: [clip.x ?? 0, y ? (clip.y ?? 0) : 0],
      speed: clip.speed ?? 1,
    })),
  };
}

function startValue(type) {
  return type === 'number' || type === 'integer' ? 0 : false;
}

function engineTransition({ from, to, duration = 0, exitTime, conditions = [] }, priority) {
  return {
    from: from === 'Any' ? 'ANY' : from,
    to,
    time: duration,
    exitTime: exitTime ?? null,
    priority,
    conditions: conditions.map(({ parameter, is = '==', value = true }) => ({
      parameterName: parameter,
      predicate: PREDICATES[is],
      value,
    })),
  };
}

/**
 * Makes a material look like its file says.
 * @param {StandardMaterial} material
 * @param {object} file - What is in the `.material.json`. Fields that are not there have defaults.
 * @param {Record<string, import('playcanvas').Texture>} [textures] - The images by their field.
 * @returns {StandardMaterial} The same material.
 */
export function applyMaterial(material, file, textures = {}) {
  const { color = [1, 1, 1], opacity = 1, normalStrength = 1, metalness = 0 } = file;
  const { gloss = 0.5, glossInvert = false, emissive = [0, 0, 0], emissiveIntensity = 1 } = file;
  const { blend = 'opaque', alphaTest = 0, twoSided = false, unlit = false } = file;
  const { tiling = [1, 1], offset = [0, 0], secondUv = [] } = file;

  // Without light, the engine only shows what a material gives off.
  const sources = unlit ? { emissiveMap: 'colorMap', colorMap: null } : {};
  for (const [field, name] of Object.entries(MAPS)) {
    const source = field in sources ? sources[field] : field;
    material[`${name}Map`] = textures[source] ?? null;
    material[`${name}MapUv`] = secondUv.includes(source) ? 1 : 0;
    material[`${name}MapTiling`].set(...tiling);
    material[`${name}MapOffset`].set(...offset);
  }
  material.diffuse.set(...(unlit ? [1, 1, 1] : color));
  material.emissive.set(...(unlit ? color : emissive));
  material.emissiveIntensity = unlit ? 1 : emissiveIntensity;
  material.diffuseVertexColor = !unlit;
  material.emissiveVertexColor = unlit;
  material.useLighting = !unlit;
  material.useSkybox = !unlit;

  material.opacity = opacity;
  material.opacityMapChannel = file.opacityChannel ?? 'a';
  material.bumpiness = normalStrength;
  material.useMetalness = true;
  material.specular.set(1, 1, 1);
  material.metalness = metalness;
  material.metalnessMapChannel = file.metalnessChannel ?? 'r';
  material.gloss = gloss;
  material.glossInvert = glossInvert;
  material.glossMapChannel = file.glossChannel ?? 'r';
  material.aoMapChannel = file.occlusionChannel ?? 'r';
  material.occludeSpecular = SPECOCC_AO;

  material.blendType = BLEND_TYPES[blend];
  material.depthWrite = blend === 'opaque';
  material.alphaTest = alphaTest;
  material.twoSidedLighting = twoSided;
  material.cull = twoSided ? CULLFACE_NONE : CULLFACE_BACK;
  material.update();
  return material;
}

/**
 * The closest entity around a skinned mesh that has all of its bones, or else most of them. Null if
 * there are none, and then the mesh is drawn as it was modelled.
 * @param {import('playcanvas').Entity} entity
 * @param {string[]} bones - Their names.
 */
export function findSkeleton(entity, bones) {
  let best = null;
  let most = 0;
  for (let candidate = entity; candidate; candidate = candidate.parent) {
    const found = bones.filter((name) => candidate.findByName(name)).length;
    if (found > most) [best, most] = [candidate, found];
    if (found === bones.length) break;
  }
  return best;
}

function assetTypeOf(path) {
  const name = path.toLowerCase();
  const types = Object.entries(ASSET_TYPES);
  const known = types.find(([, list]) => list.some((extension) => name.endsWith(`.${extension}`)));
  return known?.[0] ?? 'binary';
}

function publicUrl(path) {
  return import.meta.env.BASE_URL + path.split('/').map(encodeURIComponent).join('/');
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`status ${response.status}`);
  return response.json();
}

/** Reads a file that does not have to exist. */
async function fetchOptional(url) {
  try {
    return (await fetchJson(url)) ?? {};
  } catch {
    return {}; // there is none, or it is not JSON
  }
}
