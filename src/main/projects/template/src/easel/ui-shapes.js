import {
  BLEND_PREMULTIPLIED,
  BUFFER_DYNAMIC,
  Color,
  ElementComponent,
  ElementComponentSystem,
  IndexBuffer,
  INDEXFORMAT_UINT16,
  INDEXFORMAT_UINT32,
  Mesh,
  PIXELFORMAT_RGBA8,
  PRIMITIVE_TRIANGLES,
  SEMANTIC_ATTR8,
  SEMANTIC_ATTR9,
  SEMANTIC_COLOR,
  SEMANTIC_NORMAL,
  SEMANTIC_POSITION,
  SEMANTIC_TEXCOORD0,
  ShaderMaterial,
  Texture,
  TYPE_FLOAT32,
  VertexBuffer,
  VertexFormat,
} from 'playcanvas';
import { SHADOW_PASS } from './fonts.js';

/**
 * Round corners, borders, gradients and soft shadows of Elements, which the engine does not have. The
 * shadows are drawn from the distances in the font of a text (`fonts.js`). The others are made of
 * more corners with colors of their own, so no pixel costs more than before and one draw call can have
 * any number of different ones. In an overlay, `ui-batches.js` puts them into its list. In the world, an
 * Element gets a mesh of its own here.
 *
 * An Element that has none of it has no {@link Shape}, and nothing is done for it.
 *
 * @typedef {import('playcanvas').Entity} Entity
 */

export const shapeDefaults = {
  /** Top left, top right, bottom right and bottom left, in the units of the Element. */
  cornerRadius: [0, 0, 0, 0],
  borderWidth: 0,
  borderColor: [0, 0, 0, 1],
  gradient: 'none',
  gradientColor: [0, 0, 0, 1],
};
/** With what only a text has. */
const allDefaults = { ...shapeDefaults, shadowSoftness: 0 };
const KEYS = Object.keys(allDefaults);

/** As scripts can give them, to how they are kept. */
const toList = (color) => ('r' in color ? [color.r, color.g, color.b, color.a] : [...color]);
const read = {
  cornerRadius: (radius) =>
    (typeof radius === 'number' ? Array(4).fill(radius) : [...radius]).map((r) => Math.max(0, r)),
  borderWidth: (width) => Math.max(0, width),
  borderColor: toList,
  gradient: (gradient) => gradient,
  gradientColor: toList,
  shadowSoftness: (softness) => Math.min(1, Math.max(0, softness)),
};
/** How scripts get them. */
const tell = {
  cornerRadius: (radii) => [...radii],
  borderColor: (color) => new Color(color),
  gradientColor: (color) => new Color(color),
};

/** A color as the graphics card calculates with it. */
function toLinear([red, green, blue, opacity]) {
  const { r, g, b } = new Color(red, green, blue).linear();
  return [r, g, b, opacity];
}

/** The corners, border, gradient and soft shadow of one Element. */
class Shape {
  values = { ...allDefaults };
  /** Goes up with each change. */
  version = 0;
  isRound = false;
  /** Whether it has corners, a border or a gradient. */
  isUsed = false;

  constructor(element) {
    this.element = element;
    if (element._image) this.look = new ImageLook(element, this);
    if (element._text) this.look = new TextLook(element, this);
    const recolor = () => this.look?.update();
    element.on('set:color', recolor);
    element.on('set:opacity', recolor);
    element.once('beforeremove', () => {
      this.isUsed = false;
      this.look?.destroy();
      this.look = null;
    });
  }

  set(change) {
    const isNew = this.version === 0;
    for (const key of KEYS) if (key in change) this.values[key] = read[key](change[key]);
    const { cornerRadius, borderWidth, borderColor, gradient, gradientColor } = this.values;
    if (isNew || 'borderColor' in change || 'gradientColor' in change) {
      const { r, g, b } = this.element.color ?? Color.WHITE;
      this.first = toLinear([r, g, b, this.element.opacity ?? 1]);
      this.border = toLinear(borderColor);
      this.end = toLinear(gradientColor);
    }
    this.isRound = cornerRadius.some((radius) => radius > 0);
    this.isUsed = this.isRound || borderWidth > 0 || gradient !== 'none';
    this.version++;
    this.look?.update();
  }

  /**
   * Its colors now. The engine only knows the color of the Element, which a Button changes under the
   * pointer and a script to fade it out. The others get darker and fade with it.
   * @param {ArrayLike<number>} color - That of the Element, for the graphics card.
   */
  colors(color) {
    const tint = this.first.map((was, i) => (was > 0 ? Math.min(1, color[i] / was) : 1));
    const tinted = (own) => own.map((value, i) => value * tint[i]);
    const start = Array.from(color);
    const end = this.values.gradient === 'none' ? start : tinted(this.end);
    return { start, end, border: tinted(this.border) };
  }
}

/** The shape of an Element, if it has corners, a border or a gradient. */
export function shapeOf(element) {
  const shape = element.easelShape;
  return shape?.isUsed ? shape : null;
}

/**
 * Gives an Element corners, a border, a gradient and a soft shadow.
 * @param {ElementComponent} element
 * @param {object} data - Some of what is in {@link allDefaults}. The others stay as they are.
 */
export function setShape(element, data) {
  if (!element.easelShape) {
    const isPlain = (key) =>
      !(key in data) || String(read[key](data[key])) === String(allDefaults[key]);
    if (KEYS.every(isPlain)) return;
    element.easelShape = new Shape(element);
  }
  element.easelShape.set(data);
}

/**
 * Gives all Elements the properties for it, once. Not by itself, as Easel also reads the defaults above
 * where there is no engine.
 */
export function extendElements() {
  const { prototype } = ElementComponent;
  if ('easelShape' in prototype) return;
  Object.defineProperty(prototype, 'easelShape', { value: null, writable: true });
  for (const key of KEYS) {
    Object.defineProperty(prototype, key, {
      configurable: true,
      get() {
        const value = (this.easelShape?.values ?? allDefaults)[key];
        return tell[key]?.(value) ?? value;
      },
      set(value) {
        setShape(this, { [key]: value });
      },
    });
  }
  const { cloneComponent } = ElementComponentSystem.prototype;
  ElementComponentSystem.prototype.cloneComponent = function (entity, clone) {
    const copy = cloneComponent.call(this, entity, clone);
    const shape = entity.element.easelShape;
    if (shape) {
      setShape(copy, shape.values);
      if (copy.easelShape) copy.easelShape.first = shape.first;
      copy.easelShape?.look?.update();
    }
    return copy;
  };
}

/** The parts of a round corner in the world, where it can be as large as the window. */
const WORLD_STEPS = 16;

/** How many parts a round corner needs, so that none is a tenth of a pixel away from the circle. */
function stepsFor(pixels) {
  if (pixels === Infinity) return WORLD_STEPS;
  const angle = 2 * Math.acos(1 - Math.min(1, 0.1 / pixels));
  return Math.min(32, Math.ceil(Math.PI / 2 / angle));
}

/**
 * The points along the edge of a rectangle with round corners, counterclockwise. They can be moved
 * inward to follow the edge of its border.
 * @param {number[]} box - Left, bottom, right and top.
 * @returns {(inset: number) => number[]} The x and y of all of them, one after another.
 */
function edgeOf([left, bottom, right, top], cornerRadius, pixel) {
  const [topLeft, topRight, bottomRight, bottomLeft] = cornerRadius;
  const [width, height] = [right - left, top - bottom];
  // Corners that need more room than there is get smaller together, down to a circle.
  const fit = Math.min(
    1,
    width / (topLeft + topRight),
    width / (bottomLeft + bottomRight),
    height / (topLeft + bottomLeft),
    height / (topRight + bottomRight),
  );
  const corner = (x, y, sideX, sideY, radius, turn) => {
    const r = radius * fit;
    const steps = r > 0 ? stepsFor(r / pixel) : 0;
    const directions = [];
    for (let i = 0; i <= steps; i++) {
      const angle = (turn + (steps && i / steps)) * (Math.PI / 2);
      directions.push(Math.cos(angle), Math.sin(angle));
    }
    return { x, y, sideX, sideY, r, directions };
  };
  const corners = [
    corner(left, bottom, -1, -1, bottomLeft, 2),
    corner(right, bottom, 1, -1, bottomRight, 3),
    corner(right, top, 1, 1, topRight, 0),
    corner(left, top, -1, 1, topLeft, 1),
  ];
  const deepest = Math.min(width, height) / 2;
  return (inset) => {
    const d = Math.min(inset, deepest);
    const points = [];
    for (const { x, y, sideX, sideY, r, directions } of corners) {
      const isRound = r > 0 && r > d;
      const [centerX, centerY] = [x - sideX * (isRound ? r : d), y - sideY * (isRound ? r : d)];
      const radius = isRound ? r - d : 0;
      for (let i = 0; i < directions.length; i += 2) {
        points.push(centerX + radius * directions[i], centerY + radius * directions[i + 1]);
      }
    }
    return points;
  };
}

/**
 * The corners of what a mask lets through: the x and y of all of them, one after another.
 * @param {Shape} shape
 * @param {Mesh} mesh - That of the engine.
 * @param {number} pixel - How large a pixel is in the units of the Element.
 */
export function maskEdge({ values }, mesh, pixel) {
  return edgeOf(readImage(mesh).box, values.cornerRadius, pixel)(0);
}

/** The rectangle of an image in the mesh that the engine gives it, and its place in the texture. */
function readImage({ vertexBuffer }) {
  const data = new Float32Array(vertexBuffer.lock());
  // Each corner has a place, a normal and image coordinates: bottom right, top right, bottom left.
  return {
    box: [data[16], data[17], data[8], data[9]],
    uv: [data[22], data[23], data[14], data[15]],
  };
}

/** The numbers of a corner that {@link cutShape} makes: its place, its place in the image, its color. */
export const SHAPE_CORNER = 2 + 2 + 4;

/**
 * Cuts a shape into rectangles.
 * @param {Shape} shape
 * @param {Mesh} mesh - That of the engine.
 * @param {ArrayLike<number>} color - That of the Element, for the graphics card.
 * @param {number} pixel - How large a pixel is in the units of the Element. The edges fade out over the
 *   width of one. With 0 they do not, and are as smooth as those of other meshes.
 * @param {boolean} [isMask] - Only what a mask lets through, without a border.
 * @returns The numbers of the four corners of each, and from which rectangle on they are of the border,
 *   which has no image.
 */
export function cutShape(shape, mesh, color, pixel, isMask = false) {
  const { cornerRadius, gradient } = shape.values;
  const borderWidth = isMask ? 0 : shape.values.borderWidth;
  const { box, uv } = readImage(mesh);
  const { start, end, border } = shape.colors(color);
  const [left, bottom, right, top] = box;
  const [width, height] = [right - left, top - bottom];
  const list = [];
  if (!(width > 0 && height > 0)) return { list, borderFrom: 0 };

  const addInside = (x, y, strength) => {
    // The smooth edge goes a little beyond the image.
    const h = Math.min(1, Math.max(0, (x - left) / width));
    const v = Math.min(1, Math.max(0, (y - bottom) / height));
    list.push(x, y, uv[0] + (uv[2] - uv[0]) * h, uv[1] + (uv[3] - uv[1]) * v);
    const part = gradient === 'none' ? 0 : gradient === 'horizontal' ? h : 1 - v;
    for (let i = 0; i < 3; i++) list.push(start[i] + (end[i] - start[i]) * part);
    list.push((start[3] + (end[3] - start[3]) * part) * strength);
  };
  const addBorder = (x, y, strength) => {
    list.push(x, y, 0, 0, border[0], border[1], border[2], border[3] * strength);
  };
  const ring = (add, outer, inner, from, to) => {
    for (let i = outer.length - 2, j = 0; j < outer.length; i = j, j += 2) {
      if (outer[i] === outer[j] && outer[i + 1] === outer[j + 1]) continue;
      add(outer[i], outer[i + 1], from);
      add(outer[j], outer[j + 1], from);
      add(inner[j], inner[j + 1], to);
      add(inner[i], inner[i + 1], to);
    }
  };

  const isPlain = !shape.isRound && !(borderWidth > 0);
  const half = isPlain ? 0 : pixel / 2;
  // A thinner line than a pixel is a paler one.
  const line = borderWidth > 0 ? Math.max(borderWidth, pixel) : 0;
  const strength = line > 0 ? borderWidth / line : 0;
  const edge = edgeOf(box, cornerRadius, pixel);
  if (isMask || start[3] > 0 || end[3] > 0) {
    // It ends below the border, so that nothing shines through between the two.
    const inside = edge(line > 0 ? line : half);
    const last = inside.length - 2;
    for (let i = 2; i < last; i += 4) {
      const next = Math.min(i + 4, last);
      addInside(inside[0], inside[1], 1);
      addInside(inside[i], inside[i + 1], 1);
      addInside(inside[i + 2], inside[i + 3], 1);
      addInside(inside[next], inside[next + 1], 1);
    }
    if (half > 0) ring(addInside, edge(line > 0 ? line - pixel : -half), inside, 0, 1);
  }
  const borderFrom = list.length / (4 * SHAPE_CORNER);
  if (line > 0 && border[3] > 0) {
    const [outer, inner] = [edge(half), edge(line - half)];
    if (half > 0) ring(addBorder, edge(-half), outer, 0, strength);
    if (line > pixel) ring(addBorder, outer, inner, strength, strength);
    if (half > 0) ring(addBorder, inner, edge(line + half), strength, 0);
  }
  return { list, borderFrom };
}

/**
 * Tells how far along the gradient the corners of letters are. From the left to the right, it goes over
 * the whole text. From the top to the bottom, every line has all of it. Outside of the letters it goes
 * on, below 0 and above 1.
 * @param {ElementComponent} element
 * @param {import('playcanvas').MeshInstance} mesh - Of some of its letters.
 * @returns {((letter: number, x: number, y: number) => number) | null}
 */
export function letterGradient(element, mesh) {
  const text = element._text;
  const letters = text._meshInfo.find(({ meshInstance }) => meshInstance === mesh);
  if (!letters || text._symbolColors) return null;
  const { calculatedWidth: width, calculatedHeight: height, pivot, alignment } = element;
  if (element.easelShape.values.gradient === 'horizontal') {
    const longest = Math.max(...text._lineWidths);
    const left = -pivot.x * width + alignment.x * (width - longest);
    return (_letter, x) => (x - left) / longest;
  }
  const size = text._fontSize / 32;
  const [high, low] = text._font.reach?.() ?? [text._fontMaxY, text._fontMinY];
  const first =
    (1 - pivot.y) * height - text._fontMaxY * size - (1 - alignment.y) * (height - text.height);
  const lines = [];
  for (const [line, last] of Object.entries(letters.lines)) {
    while (lines.length <= last) lines.push(Number(line));
  }
  return (letter, _x, y) =>
    (first - (lines[letter] ?? 0) * text._scaledLineHeight + high * size - y) /
    ((high - low) * size);
}

/** What is between two colors. */
export function mixColors(from, to, part) {
  return from === to ? from : from.map((value, i) => value + (to[i] - value) * part);
}

const vertexGLSL = /* glsl */ `
attribute vec3 shape_position;
attribute vec3 shape_uv;
attribute vec4 shape_color;
uniform mat4 matrix_model;
uniform mat4 matrix_viewProjection;
varying vec3 vUv;
varying vec4 vColor;
void main(void) {
  gl_Position = matrix_viewProjection * matrix_model * vec4(shape_position, 1.0);
  vUv = shape_uv;
  vColor = shape_color;
}`;

const fragmentGLSL = /* glsl */ `
#include "gammaPS"
uniform sampler2D texture_emissiveMap;
varying vec3 vUv;
varying vec4 vColor;
void main(void) {
  vec4 color = vColor * mix(vec4(1.0), texture2D(texture_emissiveMap, vUv.xy), vUv.z);
  gl_FragColor = vec4(gammaCorrectOutput(color.rgb) * color.a, color.a);
}`;

const vertexWGSL = /* wgsl */ `
attribute shape_position: vec3f;
attribute shape_uv: vec3f;
attribute shape_color: vec4f;
uniform matrix_model: mat4x4f;
uniform matrix_viewProjection: mat4x4f;
varying vUv: vec3f;
varying vColor: vec4f;
@vertex fn vertexMain(input: VertexInput) -> VertexOutput {
  var output: VertexOutput;
  output.position = uniform.matrix_viewProjection * uniform.matrix_model * vec4f(input.shape_position, 1.0);
  output.vUv = input.shape_uv;
  output.vColor = input.shape_color;
  return output;
}`;

const fragmentWGSL = /* wgsl */ `
#include "gammaPS"
var texture_emissiveMap: texture_2d<f32>;
var texture_emissiveMapSampler: sampler;
varying vUv: vec3f;
varying vColor: vec4f;
@fragment fn fragmentMain(input: FragmentInput) -> FragmentOutput {
  var output: FragmentOutput;
  let image = textureSample(texture_emissiveMap, texture_emissiveMapSampler, input.vUv.xy);
  let color = input.vColor * mix(vec4f(1.0), image, input.vUv.z);
  output.color = vec4f(gammaCorrectOutput(color.rgb) * color.a, color.a);
  return output;
}`;

/** By the graphics device: what draws images in the world that have a shape. */
const materials = new WeakMap();
function shapeMaterial(device) {
  let material = materials.get(device);
  if (material) return material;
  material = new ShaderMaterial({
    uniqueName: 'EaselUiShape',
    attributes: {
      shape_position: SEMANTIC_POSITION,
      shape_uv: SEMANTIC_TEXCOORD0,
      shape_color: SEMANTIC_COLOR,
    },
    vertexGLSL,
    fragmentGLSL,
    vertexWGSL,
    fragmentWGSL,
  });
  material.name = 'UI shape';
  material.blendType = BLEND_PREMULTIPLIED;
  material.depthWrite = false;
  // For those without an image. The engine gives the image to the mesh by this name.
  const nothing = new Texture(device, {
    name: 'UI shape nothing',
    width: 1,
    height: 1,
    format: PIXELFORMAT_RGBA8,
    mipmaps: false,
    levels: [new Uint8Array(4).fill(255)],
  });
  material.setParameter('texture_emissiveMap', nothing);
  material.update();
  materials.set(device, material);
  return material;
}

/** Shows the shape of an image that the engine draws: in the world, or as a mask with a picture. */
class ImageLook {
  mesh = null;
  isBusy = false;
  /** Whether it is a mask in an overlay that `ui-batches.js` cannot cut its content with. */
  isDrawnMask = false;

  constructor(element, shape) {
    this.element = element;
    this.shape = shape;
    const image = (this.image = element._image);
    const { _updateMesh: updateMesh, _updateMaterial: updateMaterial } = image;
    // The engine writes the size of the Element into its own mesh, and chooses its own material.
    image._updateMesh = (mesh) => {
      this.isBusy = true;
      updateMesh.call(image, mesh === this.mesh ? image._defaultMesh : mesh);
      this.isBusy = false;
      this.update();
    };
    image._updateMaterial = (isScreenSpace) => {
      updateMaterial.call(image, isScreenSpace);
      this.update();
    };
  }

  drawMask(isDrawnMask) {
    if (this.isDrawnMask === isDrawnMask) return;
    this.isDrawnMask = isDrawnMask;
    this.update();
  }

  update() {
    const { image, shape, element } = this;
    const { _renderable: renderable, _mask: isMask } = image;
    if (this.isBusy || !renderable?.meshInstance) return;
    const isInWorld = !element._isScreenSpace();
    const isWanted =
      !image._hasUserMaterial() &&
      !image._use9Slicing() &&
      (isMask ? shape.isRound && (isInWorld || this.isDrawnMask) : shape.isUsed && isInWorld);
    const { _defaultMesh: rectangle, _colorUniform: color } = image;
    const cut = isWanted ? cutShape(shape, rectangle, color, 0, isMask) : null;
    // If nothing of it is to be seen, neither is the image as the engine draws it.
    if (!cut?.list.length) {
      if (!this.mesh || renderable.mesh !== this.mesh) return;
      renderable.setMesh(rectangle);
      renderable.setMaterial(image._material);
      return;
    }
    const { graphicsDevice } = element.system.app;
    if (!this.mesh) {
      this.mesh = new Mesh(graphicsDevice);
      this.mesh.clear(true, true);
    }
    this.write(cut);
    renderable.setMesh(this.mesh);
    // A mask is not to be seen. The material of the engine only marks where it is.
    renderable.setMaterial(isMask ? image._material : shapeMaterial(graphicsDevice));
  }

  /** Puts what `cutShape` made into the mesh. */
  write({ list, borderFrom }) {
    const { mesh } = this;
    const [positions, normals, uvs, colors, indices] = [[], [], [], [], []];
    const borderStart = borderFrom * 4 * SHAPE_CORNER;
    for (let at = 0; at < list.length; at += SHAPE_CORNER) {
      const corner = positions.length / 3;
      positions.push(list[at], list[at + 1], 0);
      normals.push(0, 0, 1);
      // Last how much of the image is to be seen there.
      uvs.push(list[at + 2], list[at + 3], at < borderStart ? 1 : 0);
      colors.push(list[at + 4], list[at + 5], list[at + 6], list[at + 7]);
      if (corner % 4 === 0) {
        indices.push(corner, corner + 1, corner + 2, corner, corner + 2, corner + 3);
      }
    }
    mesh.setPositions(positions);
    mesh.setNormals(normals);
    mesh.setUvs(0, uvs, 3);
    mesh.setColors(colors);
    mesh.setIndices(indices);
    mesh.update(PRIMITIVE_TRIANGLES);
  }

  destroy() {
    const { image, mesh } = this;
    delete image._updateMesh;
    delete image._updateMaterial;
    if (!mesh) return;
    if (image._renderable?.mesh === mesh) image._renderable.setMesh(image._defaultMesh);
    mesh.destroy();
  }
}

/** By the material of the engine for a text: the one that also lets the colors of letters fade. */
const fadingMaterials = new WeakMap();
function fadingMaterial(material) {
  let fading = fadingMaterials.get(material);
  if (fading) return fading;
  fading = material.clone();
  fading.name = 'UI gradient text';
  fading.opacityVertexColor = true;
  fading.opacityVertexColorChannel = 'a';
  fading.update();
  fadingMaterials.set(material, fading);
  return fading;
}

/** Those of texts with a soft shadow, by the ones they are made from. */
const softMaterials = new WeakMap();
function softMaterial(material) {
  let soft = softMaterials.get(material);
  if (soft) return soft;
  soft = material.clone();
  soft.name = 'UI text with a soft shadow';
  soft.setDefine('SOFT_SHADOW', true);
  soft.update();
  softMaterials.set(material, soft);
  return soft;
}

/** By the graphics device: like the corners of a text of the engine, but with colors beyond 0 and 1. */
const formats = new WeakMap();
function letterFormat(device) {
  let format = formats.get(device);
  if (format) return format;
  const numbers = (semantic, components) => ({ semantic, components, type: TYPE_FLOAT32 });
  format = new VertexFormat(device, [
    numbers(SEMANTIC_POSITION, 3),
    numbers(SEMANTIC_NORMAL, 3),
    numbers(SEMANTIC_COLOR, 4),
    numbers(SEMANTIC_TEXCOORD0, 2),
    numbers(SEMANTIC_ATTR8, 3),
    numbers(SEMANTIC_ATTR9, 3),
  ]);
  formats.set(device, format);
  return format;
}
/** The numbers of a corner in that format, and where the color is in them. */
const LETTER_CORNER = 18;
const LETTER_COLOR = 6;

const WHITE = new Float32Array([1, 1, 1, 1]);

/** Shows the gradient and the soft shadow of a text that the engine draws, which is one in the world. */
class TextLook {
  /** Whether the letters have the colors of a gradient. */
  isColored = false;
  /** Whether each letter is in the mesh once more behind all of them, for its soft shadow. */
  isDouble = false;
  /** What is in the index buffers with room for that, by the mesh. */
  orders = new WeakMap();

  constructor(element, shape) {
    this.element = element;
    this.shape = shape;
    const text = (this.text = element._text);
    const { _updateMeshes: updateMeshes, _updateMaterial: updateMaterial } = text;
    const { _updateRenderRange: updateRange } = text;
    this.arrange = () => {
      updateMeshes.call(text);
      this.isDouble = this.softness > 0;
      if (this.isDouble) this.addShadows();
    };
    text._updateMeshes = () => {
      this.makeRoom();
      this.arrange();
      this.show();
    };
    text._updateRenderRange = () => {
      updateRange.call(text);
      this.order();
    };
    text._updateMaterial = (isScreenSpace) => {
      updateMaterial.call(text, isScreenSpace);
      this.update();
    };
  }

  hasGradient() {
    const { element, shape } = this;
    return shape.isUsed && shape.values.gradient !== 'none' && !element._isScreenSpace();
  }

  /** That of the shadow in the world. An overlay has its own shader for it. */
  get softness() {
    return this.element._isScreenSpace() ? 0 : this.shape.values.shadowSoftness;
  }

  /** @returns {import('playcanvas').MeshInstance[]} */
  get meshes() {
    return this.text._meshInfo.map(({ meshInstance }) => meshInstance).filter(Boolean);
  }

  /** Makes the meshes large enough for soft shadows, and for the colors of a gradient. */
  makeRoom() {
    const { graphicsDevice } = this.element.system.app;
    const [hasGradient, isSoft] = [this.hasGradient(), this.softness > 0];
    let isNew = false;
    for (const { count, meshInstance } of this.text._meshInfo) {
      if (!meshInstance) continue;
      const { mesh } = meshInstance;
      const { vertexBuffer } = mesh;
      const format = hasGradient ? letterFormat(graphicsDevice) : vertexBuffer.getFormat();
      const corners = isSoft ? count * 4 * 2 : vertexBuffer.numVertices;
      if (vertexBuffer.getFormat() === format && vertexBuffer.numVertices === corners) continue;
      mesh.vertexBuffer = new VertexBuffer(graphicsDevice, format, corners);
      vertexBuffer.destroy();
      isNew = true;
      if (!isSoft || this.orders.has(mesh)) continue;
      const size = corners > 65535 ? INDEXFORMAT_UINT32 : INDEXFORMAT_UINT16;
      mesh.indexBuffer[0].destroy();
      mesh.indexBuffer[0] = new IndexBuffer(
        graphicsDevice,
        size,
        (corners / 4) * 6,
        BUFFER_DYNAMIC,
      );
      this.orders.set(mesh, '');
    }
    return isNew;
  }

  /** Copies all letters behind the last one, for their shadows. */
  addShadows() {
    for (const { mesh } of this.meshes) {
      const { vertexBuffer } = mesh;
      const { elements, size } = vertexBuffer.getFormat();
      const uv = elements.find(({ name }) => name === SEMANTIC_TEXCOORD0).offset / 4;
      const data = new Float32Array(vertexBuffer.lock());
      const half = data.length / 2;
      // As whole numbers, as four small ones of a color together may not be a number.
      new Uint32Array(data.buffer).copyWithin(half, 0, half);
      for (let at = half + uv; at < data.length; at += size / 4) data[at] += SHADOW_PASS;
      vertexBuffer.unlock();
    }
  }

  /** Has the shadows of the letters to be seen drawn first, then these letters. */
  order() {
    for (const { count: letters, meshInstance } of this.text._meshInfo) {
      const mesh = meshInstance?.mesh;
      if (!mesh || !this.orders.has(mesh)) continue;
      const [range] = mesh.primitive;
      const [first, count] = this.isDouble ? [range.base / 6, range.count / 6] : [0, letters];
      const order = `${this.isDouble} ${first} ${count}`;
      if (this.isDouble) Object.assign(range, { base: 0, count: count * 2 * 6 });
      if (this.orders.get(mesh) === order) continue;
      this.orders.set(mesh, order);
      const [buffer] = mesh.indexBuffer;
      const List = buffer.format === INDEXFORMAT_UINT32 ? Uint32Array : Uint16Array;
      const list = new List(buffer.lock());
      let at = 0;
      for (const start of this.isDouble ? [letters + first, first] : [0]) {
        for (let i = start; i < start + count; i++) {
          for (const corner of [0, 1, 3, 2, 3, 1]) list[at++] = i * 4 + corner;
        }
      }
      buffer.unlock();
    }
  }

  /** Shows it after a change of the Element. */
  update() {
    if (this.show()) this.text._updateRenderRange();
  }

  /** @returns Whether it had to arrange the letters again. */
  show() {
    const { shape, text } = this;
    if (!text._font || !text._material) return false;
    if (shape.values.shadowSoftness > 0) text._font.makeRoom?.();
    const { softness } = this;
    const base = softness > 0 ? softMaterial(text._material) : text._material;
    const hasGradient = this.hasGradient();
    const material = hasGradient ? fadingMaterial(base) : base;
    for (const mesh of this.meshes) {
      if (mesh.material !== material) mesh.material = material;
      if (softness > 0) mesh.setParameter('shadow_softness', softness);
    }
    const isNew = this.makeRoom();
    if (this.isColored && !hasGradient) {
      for (const mesh of this.meshes) mesh.setParameter('mesh_color', text._colorUniform);
    }
    const isOutdated = isNew || this.isDouble !== softness > 0 || (this.isColored && !hasGradient);
    if (isOutdated) this.arrange();
    this.isColored = hasGradient;
    if (hasGradient) this.showGradient();
    return isOutdated;
  }

  showGradient() {
    const { element, shape, text } = this;
    const { start, end } = shape.colors(text._colorUniform);
    for (const mesh of this.meshes) {
      const along = letterGradient(element, mesh);
      if (!along) continue;
      const { vertexBuffer } = mesh.mesh;
      const data = new Float32Array(vertexBuffer.lock());
      const letters = vertexBuffer.numVertices / 4 / (this.isDouble ? 2 : 1);
      for (let at = 0, i = 0; at < data.length; at += LETTER_CORNER, i++) {
        const part = along(Math.floor(i / 4) % letters, data[at], data[at + 1]);
        data.set(mixColors(start, end, part), at + LETTER_COLOR);
      }
      vertexBuffer.unlock();
      // All of the color is in the letters now.
      mesh.setParameter('mesh_color', WHITE);
    }
  }

  destroy() {
    delete this.text._updateMeshes;
    delete this.text._updateMaterial;
    delete this.text._updateRenderRange;
  }
}
