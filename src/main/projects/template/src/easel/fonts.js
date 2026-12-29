import {
  ADDRESS_CLAMP_TO_EDGE,
  EventHandler,
  FILTER_LINEAR,
  PIXELFORMAT_L8,
  PIXELFORMAT_RGBA8,
  ShaderChunks,
  SHADERLANGUAGE_GLSL,
  SHADERLANGUAGE_WGSL,
  string,
  Texture,
} from 'playcanvas';

/**
 * Makes fonts of the engine from TrueType files. The browser draws each letter once, and what is kept of
 * it is how far every point is from its outline. The graphics card finds the outline again at any size, so
 * text stays sharp, and can have an outline and a shadow (distance fields, like in Unity's TextMeshPro).
 */

/** How large letters are in the texture, in pixels, as the size of the font. */
const SIZE = 64;
/** How many pixels the numbers in the texture reach, and which part of them is outside of the outline:
 * more than inside, for a soft shadow of the thickest outline. */
const RANGE = 32;
const EDGE = 0.5 + 24 / 255;
/** How many pixels a shadow with a softness of 1 fades over, on each side of its edge. */
const SOFTEST = 10;
/** The room around a letter, for the largest weight, outline and shadow, and if a text with the font has a
 * soft shadow, also for that. Without one, letters take less room and are drawn faster. */
const [MARGIN, SOFT_MARGIN] = [14, 25];
/** What the image coordinates of a letter are moved by where only its soft shadow is drawn. */
export const SHADOW_PASS = 2;
/** Pixels on each side of a texture. The offset of a shadow is a part of that. */
const PAGE = 1024;
/** What is larger, such as a whole word that is one sign, is drawn smaller. */
const LARGEST = 200;
/** Letters are measured in pictures that are this many times larger. */
const DETAIL = 2;
/** How much thicker letters are on each side with the largest weight, as a part of the font size, and how
 * much thinner with the smallest: with more, the thin lines of many fonts would have gaps. */
const [BOLD, THIN] = [0.03, 0.02];
/** The engine has the sizes of letters for a font of this size. */
const UNIT = 32;
/** Fonts of before had their lines measured at this size, and texts must stay where they were. */
const LINE_SIZE = 48;
const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32));
/** What has no picture, such as line breaks and signs that only control the text. */
const UNSEEN = /^[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+$/u;

/** The fonts of the browser by the address of their file, and how many fonts here have each. */
const faces = new Map();
let nextId = 0;
/** Those that have found letters for texts and did not send them to the graphics card yet. */
const unfinished = new Set();
/** The frame in which a font last made a letter that no text needs yet. */
let lastFrame = -1;

/**
 * Loads a font. Its letters are made when a text needs them, and those of ASCII also before that, bit by
 * bit while the game runs.
 * @param {import('playcanvas').AppBase} app
 * @param {string} url
 * @param {object} [settings] - What `font-settings.json` has for it.
 * @param {(path: string) => string} [urlOf] - The URL of a file below `public`, for its fallbacks.
 */
export async function loadFont(app, url, settings, urlOf) {
  const family = await takeFace(url);
  fadeWithText(app.graphicsDevice);
  const font = new DistanceFont(app, url, family);
  await font.change(settings, urlOf);
  return font;
}

/** Sends all letters that texts wait for now. That happens by itself before the app draws a frame. */
export function finishFonts() {
  for (const font of unfinished) font.finish();
}

/** Has the browser load a font, unless it has it. @returns The name that it has there. */
async function takeFace(url) {
  let face = faces.get(url);
  if (!face) faces.set(url, (face = { users: 0, loaded: loadFace(url) }));
  face.users++;
  try {
    return (await face.loaded).family;
  } catch (error) {
    releaseFace(url);
    throw error;
  }
}

async function loadFace(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`status ${response.status}`);
  const family = 'EaselFont' + ++nextId;
  const face = new FontFace(family, await response.arrayBuffer());
  await face.load();
  document.fonts.add(face);
  return { family, face };
}

function releaseFace(url) {
  const known = faces.get(url);
  if (--known.users > 0) return;
  faces.delete(url);
  known.loaded.then(
    ({ face }) => document.fonts.delete(face),
    () => undefined, // it never was there
  );
}

/** By itself, the engine leaves the outline and the shadow of a text where they are when it fades. */
function fadeWithText(device) {
  for (const language of [SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL]) {
    const chunks = ShaderChunks.get(device, language);
    const code = chunks
      .get('msdfPS')
      ?.replace(/\b(outline|shadow) \* vec4/g, '$1 * color.a * vec4');
    if (code) chunks.set('msdfPS', withSoftShadow(code, language));
  }
}

const softShadow = (start, local) => `
${start} {
  ${local} room = ${(SOFT_MARGIN - 1) / RANGE - EDGE} - max(abs(shift.x), abs(shift.y)) - grown;
  ${local} reach = max(min(softness * ${SOFTEST / RANGE}, room), 0.5 / sharpness);
  return smoothstep(-reach, reach, place);
}`;
/**
 * How much of a soft shadow there is in a pixel, for the shaders of texts. All lengths are parts of the
 * range of the distances: how far the shadow is moved, how thick the outline is without the distance at the
 * edge of the letters, and how far in it the pixel is. It ends before the room around a letter does.
 */
export const softShadowGLSL = softShadow(
  'float softShadow(float softness, vec2 shift, float grown, float sharpness, float place)',
  'float',
);
export const softShadowWGSL = softShadow(
  'fn softShadow(softness: f32, shift: vec2f, grown: f32, sharpness: f32, place: f32) -> f32',
  'let',
);

/**
 * Lets materials with SOFT_SHADOW have a `shadow_softness`. All others stay as they are. The mesh has every
 * letter twice: first the shadows of all, moved by SHADOW_PASS, so that none falls on another letter.
 */
function withSoftShadow(code, language) {
  if (code.includes('SOFT_SHADOW')) return code;
  const isGLSL = language === SHADERLANGUAGE_GLSL;
  const [start, uniform, softness, thickness, offset, color] = isGLSL
    ? [
        'vec4 applyMsdf(',
        'uniform float shadow_softness;',
        'shadow_softness',
        'outline_thickness',
        'shadow_offset',
        'shadow_color',
      ]
    : [
        'fn applyMsdf(',
        'uniform shadow_softness: f32;',
        'uniform.shadow_softness',
        'outline_thicknessValue',
        'shadow_offsetValue',
        'shadow_colorValue',
      ];
  const hard = 'tcolor = mix(scolor, tcolor, outline);';
  const grown = `${thickness} - edge`;
  const soft = `softShadow(${softness}, ${offset} / unitRange, ${grown}, screenPxRange, sigDistShdw + ${grown})`;
  const shade = `${isGLSL ? 'vec4' : 'vec4f'}(${color}.rgb * ${color}.a, ${color}.a)`;
  const pair = isGLSL ? 'vec2' : 'vec2f';
  const [head, body] = code.split(start);
  const opening = body.indexOf('{') + 1;
  const place = `
#ifdef SOFT_SHADOW
  ${isGLSL ? 'bool' : 'let'} isShadow = vUv0.x > ${SHADOW_PASS - 0.5};
  ${isGLSL ? 'vec2' : 'let'} letterUv = vUv0 - ${isGLSL ? `(isShadow ? ${pair}(${SHADOW_PASS}.0, 0.0) : ${pair}(0.0))` : `select(${pair}(0.0), ${pair}(${SHADOW_PASS}.0, 0.0), isShadow)`};
#else
  ${isGLSL ? 'vec2' : 'let'} letterUv = vUv0;
#endif`;
  const functions = `#ifdef SOFT_SHADOW
${uniform}${isGLSL ? softShadowGLSL : softShadowWGSL}
#endif
`;
  return [
    head,
    functions,
    start,
    body.slice(0, opening),
    place,
    body.slice(opening).replaceAll('vUv0', 'letterUv'),
  ]
    .join('')
    .replace(
      hard,
      `#ifdef SOFT_SHADOW
  // Behind letters that are see-through, there is none.
  if (isShadow) { tcolor = (1.0 - outline * (1.0 - color.a)) * ${soft} * color.a * ${shade}; }
#else
  ${hard}
#endif`,
    );
}

/** What the text Elements of the engine need of a font. */
class DistanceFont extends EventHandler {
  type = 'msdf';
  intensity = 0;
  /** @type {Texture[]} */
  textures = [];
  /** The pixels of each texture, and where there is room in them. */
  pages = [];
  /** Letters that texts can use: they are on the graphics card, or will be when the next frame is drawn. */
  letters = {};
  /** Letters that are only in the pixels yet, and those that there was no room for. */
  drawn = new Map();
  waiting = new Set();
  /** Letters to make one by one. */
  rest = [];
  /** The names of the fonts to look for letters in, as in CSS, and the files of all but the first. */
  families = '';
  fallbacks = [];
  /** The room around its letters, and whether a text needs more. */
  margin = MARGIN;
  needsRoom = false;
  /** What texts multiply their line height with. */
  lineSpacing = 1;
  /** How much higher letters are. */
  rise = 0;
  /** What {@link reach} has found out. @type {number[] | null} */
  extent = null;

  constructor(app, url, family) {
    super();
    this.app = app;
    this.url = url;
    this.family = family;
    this.line = measureLine(family);
    // A text looks up all of its letters before it uses any, so this is when to add them.
    const chars = new Proxy(this.letters, {
      get: (letters, letter) => letters[letter] ?? this.find(letter),
    });
    this.data = { version: 3, intensity: 0, info: { face: family, maps: [] }, chars };
  }

  /** Gives it other settings, which the texts that have it follow. */
  async change(settings = {}, urlOf = (path) => path) {
    const { letterSpacing = 0, lineSpacing = 1, verticalOffset = 0, weight = 0 } = settings;
    const { kerning = true, fallbacks = [] } = settings;
    this.settings = settings;
    const urls = [];
    const families = [this.family];
    for (const path of fallbacks) {
      try {
        const url = urlOf(path);
        families.push(await takeFace(url));
        urls.push(url);
      } catch (error) {
        console.error(`Could not load ${path}: ${error.message}`);
      }
    }
    // It can have other settings by now, or be gone.
    if (this.settings !== settings || !this.textures) return urls.forEach(releaseFace);
    this.fallbacks.forEach(releaseFace);
    this.fallbacks = urls;
    this.lineSpacing = lineSpacing;
    this.rise = verticalOffset * UNIT;
    // Tells the shader which number is at the edge of the letters: 0 stands for the one in the middle.
    const bolder = (weight * (weight > 0 ? BOLD : THIN) * SIZE) / RANGE;
    this.intensity = this.data.intensity = 1 - 2 * (EDGE - bolder);
    if (this.families !== families.join()) {
      this.families = families.join();
      this.start();
    }
    for (const letter of [...Object.values(this.letters), ...this.drawn.values()]) {
      letter.yoffset = letter.floor - this.rise;
    }
    this.data.kerning = kerning || letterSpacing ? this.gaps(kerning, letterSpacing) : undefined;
    this.fire('render');
  }

  /** Makes all letters again. */
  start() {
    for (const texture of this.textures) texture.destroy();
    this.textures.length = this.pages.length = this.data.info.maps.length = 0;
    for (const letter of Object.keys(this.letters)) delete this.letters[letter];
    this.drawn.clear();
    this.extent = null;
    this.addPage();
    // Texts look at the height of the letters that are there before they look for theirs.
    this.letters[' '] = this.draw(' ');
    this.rest = [...ASCII];
    this.app.off('frameend', this.drawNext, this);
    this.app.on('frameend', this.drawNext, this);
  }

  /** What to add between two letters, which the engine looks up by the numbers of both. */
  gaps(kerning, letterSpacing) {
    const between = (left, right) => {
      const letter = String.fromCodePoint(right);
      // A sign that goes over the letter before stays there.
      const space = this.letters[letter]?.xadvance === 0 ? 0 : letterSpacing * UNIT;
      return (
        space + (kerning ? measureKerning(String.fromCodePoint(left) + letter, this.families) : 0)
      );
    };
    const row = (left) =>
      new Proxy({}, { get: (row, right) => (row[right] ??= between(left, +right)) });
    return new Proxy({}, { get: (rows, left) => (rows[left] ??= row(+left)) });
  }

  /** How far capitals go above the line that texts arrange letters on, and letters such as "g" below it. */
  reach() {
    if (!this.extent) {
      const brush = getBrush();
      brush.font = `${SIZE * DETAIL}px ${this.families}`;
      const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } =
        brush.measureText('Hg');
      this.extent = [up, -down].map((y) => this.line.baseline + (y / (SIZE * DETAIL)) * UNIT);
    }
    return this.extent.map((y) => y + this.rise);
  }

  /** Listens to it. A text does that when it gets the font, before it arranges its letters. */
  on(name, callback, listener) {
    if (name === 'render') spaceLines(listener);
    return super.on(name, callback, listener);
  }

  /** Adds the letters of a text. Texts do that themselves, but all at once takes less time. */
  updateTextures(text) {
    const pages = this.pages.length;
    for (const letter of string.getSymbols(text.normalize('NFC'))) {
      if (this.letters[letter] || UNSEEN.test(letter)) continue;
      if (!this.drawn.has(letter)) this.drawn.set(letter, this.draw(letter, true));
    }
    this.send();
    // Texts only know the textures of when they got the font.
    if (this.pages.length > pages) this.fire('render');
  }

  /** Adds a letter for the text that is being laid out. If it needs another texture, it comes later. */
  find(letter) {
    if (typeof letter !== 'string' || UNSEEN.test(letter) || !this.textures) return undefined;
    const found = this.drawn.get(letter) ?? this.draw(letter, false);
    if (found) this.letters[letter] = found;
    else this.waiting.add(letter);
    this.finishLater();
    return found;
  }

  /** Makes its letters again with room for a soft shadow, before the next frame. */
  makeRoom() {
    if (this.margin === SOFT_MARGIN || this.needsRoom) return;
    this.needsRoom = true;
    this.finishLater();
  }

  finishLater() {
    if (!unfinished.has(this)) this.app.once('prerender', this.finish, this);
    unfinished.add(this);
  }

  finish() {
    if (this.needsRoom && this.textures) {
      this.needsRoom = false;
      this.margin = SOFT_MARGIN;
      this.start();
      this.fire('render');
    }
    unfinished.delete(this);
    this.app.off('prerender', this.finish, this);
    if (!this.textures) return;
    const letters = [...this.waiting].join('');
    this.waiting.clear();
    if (letters) this.updateTextures(letters);
    else this.send();
  }

  /** Makes a letter that no text needs yet, so that the first one that does has less to wait for. */
  drawNext() {
    // One in each frame, also with several fonts.
    if (this.app.frame === lastFrame) return;
    lastFrame = this.app.frame;
    const letter = this.rest.pop();
    if (!this.letters[letter] && !this.drawn.has(letter)) {
      const drawn = this.draw(letter, false);
      if (drawn) this.drawn.set(letter, drawn);
    }
    if (this.rest.length > 0) return;
    this.app.off('frameend', this.drawNext, this);
    this.send();
  }

  /** Sends the last texture to the graphics card. New letters are only in that one. */
  send() {
    if (this.textures.length > 0) this.textures.at(-1).upload();
    for (const [letter, drawn] of this.drawn) this.letters[letter] = drawn;
    this.drawn.clear();
  }

  /** @returns What the engine knows about a letter, or undefined if there is no room for it. */
  draw(letter, canAddPage) {
    const picture = drawLetter(letter, this.families, this.margin);
    const { size, scale, left, below, width } = picture;
    let map = this.pages.length - 1;
    let place = size === 0 ? { x: 0, y: 0 } : findRoom(this.pages[map], size);
    if (!place) {
      if (!canAddPage) return undefined;
      map = this.addPage();
      place = findRoom(this.pages[map], size);
    }
    if (size > 0) {
      measureDistances(picture, this.pages[map].pixels, place, this.textures[map].format);
    }
    const { baseline, height } = this.line;
    const floor = below / scale - baseline;
    return {
      id: string.getCodePoint(letter),
      letter,
      ...place,
      width: size,
      height: size,
      xadvance: width / scale,
      xoffset: left / scale,
      floor,
      yoffset: floor - this.rise,
      scale,
      range: RANGE / scale,
      map,
      bounds: [0, 0, size / scale, height],
    };
  }

  addPage() {
    this.send();
    const { graphicsDevice } = this.app;
    // Only one number for each pixel, where that can be drawn as if it was in all colors.
    const format = graphicsDevice.isWebGPU ? PIXELFORMAT_RGBA8 : PIXELFORMAT_L8;
    const pixels = new Uint8Array(PAGE * PAGE * (format === PIXELFORMAT_L8 ? 1 : 4));
    const texture = new Texture(graphicsDevice, {
      name: `font-${this.family}-${this.pages.length}`,
      width: PAGE,
      height: PAGE,
      format,
      // What is far away gets the distance itself, which a smaller copy would only blur.
      mipmaps: false,
      minFilter: FILTER_LINEAR,
      magFilter: FILTER_LINEAR,
      addressU: ADDRESS_CLAMP_TO_EDGE,
      addressV: ADDRESS_CLAMP_TO_EDGE,
      levels: [pixels],
    });
    this.textures.push(texture);
    this.data.info.maps.push({ width: PAGE, height: PAGE });
    return this.pages.push({ pixels, rows: [], bottom: 0 }) - 1;
  }

  destroy() {
    this.app.off('frameend', this.drawNext, this);
    [this.url, ...this.fallbacks].forEach(releaseFace);
    for (const texture of this.textures ?? []) texture.destroy();
    this.textures = null;
  }
}

/** Has a text multiply its line height with that of its font, for which the engine has no setting. */
function spaceLines(text) {
  const field = Object.getOwnPropertyDescriptor(text ?? {}, '_scaledLineHeight');
  if (!field || field.get) return;
  let { value } = field;
  Object.defineProperty(text, '_scaledLineHeight', {
    get: () => value * (text._font?.lineSpacing ?? 1),
    set: (height) => {
      value = height;
    },
  });
}

/** Finds a place for a square in a texture, in rows of about the same height. */
function findRoom(page, size) {
  const fits = (row, height) => row.height >= size && row.height <= height && row.x + size <= PAGE;
  let row = page.rows.find((r) => fits(r, size + 8));
  if (!row && page.bottom + size <= PAGE) {
    row = { x: 0, y: page.bottom, height: size };
    page.rows.push(row);
    page.bottom += size;
  }
  row ??= page.rows.find((r) => fits(r, Infinity));
  if (!row) return null;
  const place = { x: row.x, y: row.y };
  row.x += size;
  return place;
}

/** How high a line of text is, and its baseline above the bottom of that, as the page has it. */
function measureLine(family) {
  const line = document.createElement('div');
  const letter = document.createElement('span');
  const mark = document.createElement('div');
  letter.textContent = 'x';
  Object.assign(mark.style, { display: 'inline-block', width: '1px', height: '0px' });
  line.append(letter, mark);
  line.style.font = `${LINE_SIZE}px ${family}`;
  document.body.append(line);
  mark.style.verticalAlign = 'baseline';
  const ascent = mark.offsetTop - letter.offsetTop;
  mark.style.verticalAlign = 'bottom';
  const height = mark.offsetTop - letter.offsetTop;
  line.remove();
  const scale = LINE_SIZE / UNIT;
  return {
    baseline: (height - ascent + 2) / scale,
    height: (Math.max(LINE_SIZE, height) + 4) / scale,
  };
}

/** @type {CanvasRenderingContext2D} */
let brush;
function getBrush() {
  if (brush) return brush;
  const side = (LARGEST + 2 * SOFT_MARGIN) * DETAIL;
  const canvas = Object.assign(document.createElement('canvas'), { width: side, height: side });
  brush = canvas.getContext('2d', { willReadFrequently: true });
  brush.fillStyle = '#fff';
  return brush;
}

/**
 * How much closer two letters are than the sum of their widths, for the engine: below 0 for "AV". The
 * browser finds it in the font. Where it cannot be asked, there is none.
 */
function measureKerning(pair, families) {
  const brush = getBrush();
  brush.font = `${SIZE * DETAIL}px ${families}`;
  // The difference, as the width of two letters that the font draws as one sign has nothing to do with it.
  const [close, plain] = ['normal', 'none'].map((kerning) => {
    brush.fontKerning = kerning;
    return brush.measureText(pair).width;
  });
  return ((close - plain) / (SIZE * DETAIL)) * UNIT;
}

/**
 * Draws a letter, larger than it will be in the texture.
 * @returns {{ size: number, scale: number, left: number, below: number, width: number, image: ImageData }}
 *   The pixels in the texture on each side, 0 if there is nothing to see. Then in these pixels: its size
 *   for the engine, where the letter starts in it, how far it goes below the baseline, and how far the
 *   next one is.
 */
function drawLetter(letter, families, margin) {
  const brush = getBrush();
  const measure = (fontSize) => {
    brush.font = `${fontSize * DETAIL}px ${families}`;
    const box = brush.measureText(letter);
    const sides = ['Left', 'Right', 'Ascent', 'Descent'];
    const [left, right, up, down] = sides.map((side) =>
      Math.ceil(box[`actualBoundingBox${side}`] / DETAIL),
    );
    return { left, right, up, down, width: box.width / DETAIL, ink: [left + right, up + down] };
  };
  let fontSize = SIZE;
  let box = measure(fontSize);
  if (Math.max(...box.ink) > LARGEST) {
    fontSize *= (LARGEST - 2) / Math.max(...box.ink);
    box = measure(fontSize);
  }
  const { left, up, width, ink } = box;
  const scale = fontSize / UNIT;
  if (Math.min(...ink) <= 0) return { size: 0, scale, left: 0, below: 0, width };
  const size = Math.max(...ink) + 2 * margin;
  const side = size * DETAIL;
  brush.clearRect(0, 0, side, side);
  brush.fillText(letter, (left + margin) * DETAIL, (up + margin) * DETAIL);
  return {
    size,
    scale,
    left: left + margin,
    below: size - up - margin,
    width,
    margin,
    image: brush.getImageData(0, 0, side, side),
  };
}

/** Its square is still a number that the lists below can have. */
const FAR = 1e15;
/** For how much of a pixel is covered: the squares of how far it is from the outline, if it is on it. */
const OUTSIDE = Float32Array.from({ length: 256 }, (_, i) =>
  i === 0 ? FAR * FAR : Math.max(0, 0.5 - i / 255) ** 2,
);
const INSIDE = OUTSIDE.map((_, i) => OUTSIDE[255 - i]);
/** What to calculate with, large enough for the largest letter so far. */
let room = { count: 0 };

/** Writes how far each pixel of a letter is from its outline into the texture, brighter inside. */
function measureDistances({ size, image, margin }, pixels, { x, y }, format) {
  const { data } = image;
  const side = size * DETAIL;
  const count = side * side;
  if (count > room.count) {
    room = {
      count,
      outside: new Float32Array(count),
      inside: new Float32Array(count),
      values: new Float32Array(side),
      bounds: new Float32Array(side + 1),
      nearest: new Uint16Array(side),
    };
  }
  const { outside, inside, values, bounds, nearest } = room;
  for (let i = 0; i < count; i++) {
    const covered = data[i * 4 + 3];
    outside[i] = OUTSIDE[covered];
    inside[i] = INSIDE[covered];
  }
  // The letter has empty pixels around it, so that inside of it there is nothing to do for them.
  const empty = (margin - 1) * DETAIL;
  for (let column = empty; column < side - empty; column++) {
    scan(outside, values, column, side, side);
    scan(inside, values, column, side, side);
  }
  for (let row = 0; row < side; row++) {
    spread(outside, values, bounds, nearest, row * side, side);
    if (row < empty || row >= side - empty) continue;
    spread(inside, values, bounds, nearest, row * side, side);
  }
  const channels = format === PIXELFORMAT_L8 ? 1 : 4;
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      let distance = 0;
      for (let i = 0; i < DETAIL; i++) {
        const at = (row * DETAIL + i) * side + column * DETAIL;
        for (let j = 0; j < DETAIL; j++) {
          distance += Math.sqrt(inside[at + j]) - Math.sqrt(outside[at + j]);
        }
      }
      const value = EDGE + distance / DETAIL ** 3 / RANGE;
      const to = ((y + row) * PAGE + x + column) * channels;
      const shade = Math.round(Math.min(1, Math.max(0, value)) * 255);
      for (let i = 0; i < channels; i++) pixels[to + i] = shade;
    }
  }
}

/** Finds the square of the distance to the nearest pixel of the outline or behind it, in one column. */
function scan(grid, values, start, step, length) {
  let distance = FAR;
  let offset = 0;
  for (let i = 0, at = start; i < length; i++, at += step) {
    const value = grid[at];
    values[i] = value;
    distance++;
    if (value < 1) [distance, offset] = [0, value];
    else grid[at] = distance * distance + offset;
  }
  distance = FAR;
  for (let i = length - 1, at = start + i * step; i >= 0; i--, at -= step) {
    distance++;
    if (values[i] < 1) [distance, offset] = [0, values[i]];
    else grid[at] = Math.min(grid[at], distance * distance + offset);
  }
}

/**
 * Finds the same in two directions, along a row, from what {@link scan} found (Felzenszwalb and
 * Huttenlocher, Distance Transforms of Sampled Functions).
 */
function spread(grid, values, bounds, nearest, start, length) {
  nearest[0] = 0;
  bounds[0] = -FAR;
  bounds[1] = FAR;
  values[0] = grid[start];
  for (let q = 1, k = 0; q < length; q++) {
    const value = grid[start + q];
    values[q] = value;
    let crossing;
    do {
      const r = nearest[k];
      crossing = ((value - values[r]) / (q - r) + q + r) / 2;
    } while (crossing <= bounds[k] && --k > -1);
    k++;
    nearest[k] = q;
    bounds[k] = crossing;
    bounds[k + 1] = FAR;
  }
  for (let q = 0, k = 0; q < length; q++) {
    while (bounds[k + 1] < q) k++;
    const r = nearest[k];
    grid[start + q] = values[r] + (q - r) * (q - r);
  }
}
