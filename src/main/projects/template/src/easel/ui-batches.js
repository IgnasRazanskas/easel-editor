import {
  BLEND_PREMULTIPLIED,
  BUFFER_DYNAMIC,
  CULLFACE_NONE,
  GraphNode,
  IndexBuffer,
  INDEXFORMAT_UINT16,
  INDEXFORMAT_UINT32,
  Mesh,
  MeshInstance,
  PIXELFORMAT_RGBA8,
  PRIMITIVE_TRIANGLES,
  SEMANTIC_COLOR,
  SEMANTIC_POSITION,
  SEMANTIC_TEXCOORD0,
  ShaderMaterial,
  Texture,
  TYPE_FLOAT32,
  VertexBuffer,
  VertexFormat,
} from 'playcanvas';
import { SHADOW_PASS, softShadowGLSL, softShadowWGSL } from './fonts.js';
import {
  cutShape,
  letterGradient,
  maskEdge,
  mixColors,
  SHAPE_CORNER,
  shapeOf,
} from './ui-shapes.js';

/**
 * Draws the UI that covers the window with as few draw calls as it can. By itself, the engine draws
 * every image and every text of its own. Here the corners of all of them go into one list, in the order
 * in which they cover each other, and one draw call draws all that need no more than a few images.
 * What stays as it is costs nothing but a look at it, and what changes only writes its own corners.
 *
 * Masks that are plain rectangles need no draw calls either: what is in them is cut to size here. What
 * the list cannot have, such as a tiled image or one with a material of its own, is drawn by the engine
 * at its place between the others. Round corners, borders and gradients are only more corners in the list.
 *
 * @typedef {import('playcanvas').AppBase} AppBase
 * @typedef {import('playcanvas').Entity} Entity
 * @typedef {import('playcanvas').Layer} Layer
 */

/** How many images one draw call can have. Every phone has at least twice as many. */
const IMAGES = 8;
/**
 * What a corner has: its place in the window, the number of its image, its place there, and its color.
 * A text also has a style, which comes on top of the number: that of the first one adds IMAGES to it.
 */
const CORNER = 3 + 2 + 4;
const QUAD = 4 * CORNER;
/** Of an image in a draw call. Those without one have this instead. */
const PLAIN = -1;
/** The numbers of a corner while it is cut to size: its place in both, and its color if each has its own. */
const POINT = 4;
const COLORED_POINT = SHAPE_CORNER;
/** How far beyond the edge of a mask something can be without being cut: a hundredth of a pixel. */
const TOLERANCE = 1e-5;
/** How many styles the texts of one draw call can have, and the numbers of each, in groups of four. */
const STYLES = 16;
const STYLE = 16;
/** Where in those the softness of the shadow is. Above 0, each letter is there twice, first as a shadow. */
const SOFTNESS = 6;

const eachImage = (line) => Array.from({ length: IMAGES }, (_, i) => line(i)).join('\n');

const vertexGLSL = /* glsl */ `
attribute vec3 ui_place;
attribute vec2 ui_uv;
attribute vec4 ui_color;
uniform float projectionFlipY;
varying vec2 vUv;
varying vec4 vColor;
varying float vImage;
void main(void) {
  gl_Position = vec4(ui_place.x, ui_place.y * projectionFlipY, 0.0, 1.0);
  vUv = ui_uv;
  vColor = ui_color;
  vImage = ui_place.z;
}`;

const fragmentGLSL = /* glsl */ `
#include "gammaPS"
varying vec2 vUv;
varying vec4 vColor;
varying float vImage;
${eachImage((i) => `uniform sampler2D ui_image${i};`)}
uniform vec4 ui_styles[${(STYLES * STYLE) / 4}];
vec4 imageColor(float image, vec2 uv) {
  if (image < -0.5) return vec4(1.0);
  ${eachImage((i) => `if (image < ${i}.5) return texture2D(ui_image${i}, uv);`)}
  return vec4(1.0);
}
float distanceAt(float image, vec2 uv) {
  vec3 color = imageColor(image, uv).rgb;
  return max(min(color.r, color.g), min(max(color.r, color.g), color.b));
}
${softShadowGLSL}
vec4 textColor(vec2 uvWidth) {
  bool isShadow = vUv.x > ${SHADOW_PASS - 0.5};
  vec2 uv = isShadow ? vUv - vec2(${SHADOW_PASS}.0, 0.0) : vUv;
  float number = floor((vImage + 0.5) / ${IMAGES}.0);
  float image = vImage - number * ${IMAGES}.0;
  int style = (int(number) - 1) * ${STYLE / 4};
  vec4 look = ui_styles[style];
  vec2 offset = ui_styles[style + 1].xy;
  float softness = ui_styles[style + 1].z;
  vec4 outlineColor = ui_styles[style + 2];
  vec4 shadowColor = ui_styles[style + 3];
  float place = distanceAt(image, uv) - look.y;
  float sharpness = max(0.5 * dot(look.zw, 1.0 / uvWidth), 2.5);
  float inside = clamp(sharpness * place + 0.5, 0.0, 1.0);
  float outline = clamp(sharpness * (place + look.x) + 0.5, 0.0, 1.0);
  // A gradient goes on around the letters, where only their outline is.
  vec4 plain = clamp(vColor, 0.0, 1.0);
  if (isShadow) {
    float grown = look.x - look.y;
    float shadow = softShadow(softness, offset / look.zw, grown, sharpness, distanceAt(image, uv - offset) + grown);
    // Behind letters that are see-through, there is none.
    return vec4(shadowColor.rgb, shadow * (1.0 - outline * (1.0 - plain.a)) * shadowColor.a * plain.a);
  }
  vec4 color = outline > inside ? outline * vec4(outlineColor.rgb * outlineColor.a, outlineColor.a) : vec4(0.0);
  color = mix(color, vec4(plain.rgb, 1.0), inside);
  if (softness == 0.0 && offset != vec2(0.0)) {
    float shadow = clamp(sharpness * (distanceAt(image, uv - offset) - look.y + look.x) + 0.5, 0.0, 1.0);
    vec4 behind = shadow > outline ? shadow * vec4(shadowColor.rgb * shadowColor.a, shadowColor.a) : color;
    color = mix(behind, color, outline);
  } 
  return vec4(color.rgb / max(color.a, 0.0001), color.a * plain.a);
}
void main(void) {
  vec2 uvWidth = max(fwidth(vUv), vec2(1e-6));
  vec4 color = vImage < ${IMAGES}.0 - 0.5 ? vColor * imageColor(vImage, vUv) : textColor(uvWidth);
  gl_FragColor = vec4(gammaCorrectOutput(color.rgb) * color.a, color.a);
}`;

const vertexWGSL = /* wgsl */ `
attribute ui_place: vec3f;
attribute ui_uv: vec2f;
attribute ui_color: vec4f;
uniform projectionFlipY: f32;
varying vUv: vec2f;
varying vColor: vec4f;
varying vImage: f32;
@vertex fn vertexMain(input: VertexInput) -> VertexOutput {
  var output: VertexOutput;
  output.position = vec4f(input.ui_place.x, input.ui_place.y * uniform.projectionFlipY, 0.0, 1.0);
  output.vUv = input.ui_uv;
  output.vColor = input.ui_color;
  output.vImage = input.ui_place.z;
  return output;
}`;

const fragmentWGSL = /* wgsl */ `
#include "gammaPS"
varying vUv: vec2f;
varying vColor: vec4f;
varying vImage: f32;
${eachImage((i) => `var ui_image${i}: texture_2d<f32>;\nvar ui_image${i}_sampler: sampler;`)}
uniform ui_styles: array<vec4f, ${(STYLES * STYLE) / 4}>;
fn imageColor(uv: vec2f, image: f32, dx: vec2f, dy: vec2f) -> vec4f {
  if (image < -0.5) { return vec4f(1.0); }
  ${eachImage(
    (i) =>
      `if (image < ${i}.5) { return textureSampleGrad(ui_image${i}, ui_image${i}_sampler, uv, dx, dy); }`,
  )}
  return vec4f(1.0);
}
fn distanceAt(uv: vec2f, image: f32, dx: vec2f, dy: vec2f) -> f32 {
  let color = imageColor(uv, image, dx, dy);
  return max(min(color.r, color.g), min(max(color.r, color.g), color.b));
}
${softShadowWGSL}
fn textColor(place_in: vec2f, slot: f32, plain: vec4f, dx: vec2f, dy: vec2f) -> vec4f {
  let isShadow = place_in.x > ${SHADOW_PASS - 0.5};
  let uv = select(place_in, place_in - vec2f(${SHADOW_PASS}.0, 0.0), isShadow);
  let number = floor((slot + 0.5) / ${IMAGES}.0);
  let image = slot - number * ${IMAGES}.0;
  let style = (i32(number) - 1) * ${STYLE / 4};
  let look = uniform.ui_styles[style];
  let offset = uniform.ui_styles[style + 1].xy;
  let softness = uniform.ui_styles[style + 1].z;
  let outlineColor = uniform.ui_styles[style + 2];
  let shadowColor = uniform.ui_styles[style + 3];
  let place = distanceAt(uv, image, dx, dy) - look.y;
  let uvWidth = max(abs(dx) + abs(dy), vec2f(1e-6));
  let sharpness = max(0.5 * dot(look.zw, 1.0 / uvWidth), 2.5);
  let inside = clamp(sharpness * place + 0.5, 0.0, 1.0);
  let outline = clamp(sharpness * (place + look.x) + 0.5, 0.0, 1.0);
  if (isShadow) {
    let grown = look.x - look.y;
    let shadow = softShadow(softness, offset / look.zw, grown, sharpness, distanceAt(uv - offset, image, dx, dy) + grown);
    return vec4f(shadowColor.rgb, shadow * (1.0 - outline * (1.0 - plain.a)) * shadowColor.a * plain.a);
  }
  var color = select(vec4f(0.0), outline * vec4f(outlineColor.rgb * outlineColor.a, outlineColor.a), outline > inside);
  color = mix(color, vec4f(plain.rgb, 1.0), inside);
  if (softness == 0.0 && any(offset != vec2f(0.0))) {
    let shadow = clamp(sharpness * (distanceAt(uv - offset, image, dx, dy) - look.y + look.x) + 0.5, 0.0, 1.0);
    let behind = select(color, shadow * vec4f(shadowColor.rgb * shadowColor.a, shadowColor.a), shadow > outline);
    color = mix(behind, color, outline);
  }
  return vec4f(color.rgb / max(color.a, 0.0001), color.a * plain.a);
}
@fragment fn fragmentMain(input: FragmentInput) -> FragmentOutput {
  var output: FragmentOutput;
  let dx = dpdx(input.vUv);
  let dy = dpdy(input.vUv);
  var color: vec4f;
  if (input.vImage < ${IMAGES}.0 - 0.5) {
    color = input.vColor * imageColor(input.vUv, input.vImage, dx, dy);
  } else {
    // A gradient goes on around the letters, where only their outline is.
    let plain = clamp(input.vColor, vec4f(0.0), vec4f(1.0));
    color = textColor(input.vUv, input.vImage, plain, dx, dy);
  }
  output.color = vec4f(gammaCorrectOutput(color.rgb) * color.a, color.a);
  return output;
}`;

/** How often a buffer was written, which the engine does not tell. */
const writes = new WeakMap();
function writesOf(buffer) {
  let count = writes.get(buffer);
  if (count) return count;
  count = { value: 0 };
  writes.set(buffer, count);
  const { unlock } = buffer;
  buffer.unlock = function (...range) {
    count.value++;
    return unlock.apply(this, range);
  };
  return count;
}

const dataOf = (mesh, name) => mesh.getParameter(name)?.data;
const byDrawOrder = (a, b) => a.drawOrder - b.drawOrder;

/** The numbers of the corners of a mesh, and where in them the place and the image coordinates are. */
function readCorners({ vertexBuffer }) {
  const { elements, size } = vertexBuffer.getFormat();
  const at = (name) => elements.find((element) => element.name === name).offset / 4;
  return {
    data: new Float32Array(vertexBuffer.lock()),
    size: size / 4,
    place: at(SEMANTIC_POSITION),
    uv: at(SEMANTIC_TEXCOORD0),
  };
}

/**
 * What the shader needs to draw a text from the distances in its font: how thick the outline is, the
 * distance at the edge of the letters and how fast it changes, where the shadow is and how soft, and their
 * colors.
 */
function addStyle(numbers, mesh, { width, height }, softness) {
  const number = (name) => mesh.getParameter(name).data;
  const [thickness, range] = [number('outline_thickness'), number('font_pxrange')];
  numbers.push(thickness, 0.5 - 0.5 * number('font_sdfIntensity'), range / width, range / height);
  const offset = number('shadow_offset');
  numbers.push(offset[0], offset[1], softness, 0);
  // Colors that do not show must not make texts different.
  numbers.push(...(thickness > 0 ? number('outline_color') : NO_COLOR));
  const hasShadow = offset[0] !== 0 || offset[1] !== 0 || softness > 0;
  numbers.push(...(hasShadow ? number('shadow_color') : NO_COLOR));
}
const NO_COLOR = [0, 0, 0, 0];

const isEqual = (a, b) => a?.length === b?.length && (a ?? []).every((value, i) => value === b[i]);

/** One mesh of an Element: its image, its text in one texture of the font, or the end of its mask. */
class Part {
  drawOrder = 0;
  visible = false;
  /** Whether the engine draws it. */
  isAlone = false;
  /** @type {import('playcanvas').Texture | null} */
  image = null;
  /** @type {import('playcanvas').StencilParameters | null} */
  stencil = null;
  /** How to draw a text from the distances in its font. @type {number[] | null} */
  style = null;
  /** What it looked like when its corners were made. */
  state = [];
  /** Its rectangles, cut to size, as they are in the list. */
  corners = new Float32Array(QUAD);
  quads = 0;
  /** Where it is in the list, in rectangles, and the number of its image and style there. */
  start = 0;
  slot = PLAIN;
  /** From which of its rectangles on they have no image: those of its border. */
  borderFrom = Infinity;
  /** What `cutShape` made for it, which stays while it only moves or turns, and what that was made of. */
  outline = null;

  constructor(mesh) {
    this.mesh = mesh;
  }

  /** @param {ArrayLike<number> | null} color - Null if each corner of the polygon has its own. */
  add(polygon, count, color) {
    // As triangles around its first corner, two in each rectangle.
    for (let i = 1; i < count - 1; i += 2) {
      const at = this.quads++ * QUAD;
      this.makeRoom(this.quads);
      this.addCorner(at, polygon, 0, color);
      this.addCorner(at + CORNER, polygon, i, color);
      this.addCorner(at + 2 * CORNER, polygon, i + 1, color);
      this.addCorner(at + 3 * CORNER, polygon, Math.min(i + 2, count - 1), color);
    }
  }

  makeRoom(quads) {
    if (quads * QUAD <= this.corners.length) return;
    const larger = new Float32Array(Math.max(quads * QUAD, this.corners.length * 2));
    larger.set(this.corners);
    this.corners = larger;
  }

  /** Adds the rectangles of its outline at its place in the window. */
  addOutline({ data }) {
    const { list, borderFrom } = this.outline;
    this.quads = list.length / (4 * SHAPE_CORNER);
    this.borderFrom = borderFrom;
    this.makeRoom(this.quads);
    const { corners } = this;
    for (let from = 0, at = 0; from < list.length; from += SHAPE_CORNER, at += CORNER) {
      const [x, y] = [list[from], list[from + 1]];
      corners[at] = data[0] * x + data[4] * y + data[12];
      corners[at + 1] = data[1] * x + data[5] * y + data[13];
      corners[at + 3] = list[from + 2];
      corners[at + 4] = list[from + 3];
      corners[at + 5] = list[from + 4];
      corners[at + 6] = list[from + 5];
      corners[at + 7] = list[from + 6];
      corners[at + 8] = list[from + 7];
    }
  }

  addCorner(at, polygon, i, color) {
    const { corners } = this;
    const from = i * (color ? POINT : COLORED_POINT);
    corners[at] = polygon[from];
    corners[at + 1] = polygon[from + 1];
    corners[at + 2] = PLAIN;
    corners[at + 3] = polygon[from + 2];
    corners[at + 4] = polygon[from + 3];
    for (let k = 0; k < 4; k++) corners[at + 5 + k] = color ? color[k] : polygon[from + POINT + k];
  }
}

/**
 * The rectangle of a mask, which can have round corners, as the line on each of its sides: what is inside
 * has a positive distance.
 */
class Cut {
  /** The frame in which the mask was last there, as a plain rectangle. */
  frame = -1;
  version = 0;
  isEmpty = true;
  /** What it was made of. @type {number[]} */
  state = [];
  /** Three numbers each: what to multiply x and y with, and what to add. @type {number[]} */
  sides = [];

  /** @param {number[]} corners - The x and y of each. */
  set(corners) {
    const { length } = corners;
    let area = 0;
    for (let i = 0; i < length; i += 2) {
      const next = (i + 2) % length;
      area += corners[i] * corners[next + 1] - corners[next] * corners[i + 1];
    }
    const turn = Math.sign(area);
    this.sides.length = 0;
    for (let i = 0; i < length; i += 2) {
      const [x, y] = [corners[i], corners[i + 1]];
      const next = (i + 2) % length;
      const [dx, dy] = [corners[next] - x, corners[next + 1] - y];
      const scale = turn / Math.hypot(dx, dy);
      if (!Number.isFinite(scale)) continue; // two corners at the same place
      this.sides.push(-dy * scale, dx * scale, (dy * x - dx * y) * scale);
    }
    this.isEmpty = turn === 0;
  }
}

/**
 * Has the cameras of a layer draw the Elements of another one together.
 * @param {AppBase} app
 * @param {Layer} elements - Where the Elements are. It is not drawn itself.
 * @param {Layer} drawn - What the cameras draw. Without anything else in it, and sorted by draw order.
 */
export function batchUi(app, elements, drawn) {
  const batches = new UiBatches(app, elements, drawn);
  // Now all of them are where they belong, and the engine has not looked at what is in the layer yet.
  app.scene.on('precull', (camera) => {
    // There is no camera while the engine looks for what casts a shadow.
    if (!camera?.layers.includes(drawn.id)) return;
    batches.update(camera.renderTarget ?? app.graphicsDevice);
  });
}

class UiBatches {
  /** @type {WeakMap<MeshInstance, Part>} */
  parts = new WeakMap();
  /** The meshes of the Elements in the last frame, and those to be seen, in the order to draw them in. */
  sources = [];
  order = [];
  /** @type {WeakMap<Entity, Cut>} - By the entity of the mask. */
  cuts = new WeakMap();
  /** The outermost masks of those that the engine has to draw, because one of them is no plain rectangle. */
  drawnMasks = new Set();
  frame = 0;
  versions = 0;
  /** The draw calls that this makes, some of them for later, and all there are now. */
  batches = [];
  shown = [];
  capacity = 0;
  /** That of the window, in pixels. */
  width = 0;
  height = 0;
  node = new GraphNode('Overlay UI');
  state = [];
  /** What is being cut to size, and how many numbers each of its corners has. */
  polygon = [];
  spare = [];
  point = POINT;
  /** The sides of masks that go through what is being made, as in {@link Cut}. */
  sides = [];

  constructor(app, elements, drawn) {
    this.app = app;
    this.elements = elements;
    this.drawn = drawn;
    const { graphicsDevice: device } = app;
    const { element } = app.systems;
    // What the engine gives to Elements that have no material of their own.
    this.kinds = new Map([
      [element.getImageElementMaterial(true, false, false, false), 'image'],
      [element.getImageElementMaterial(true, true, false, false), 'image'],
      [element.getImageElementMaterial(true, false, true, false), 'sliced'],
      [element.getTextElementMaterial(true, false, false), 'text'],
      [element.getTextElementMaterial(true, true, false), 'distances'],
    ]);
    this.format = new VertexFormat(device, [
      { semantic: SEMANTIC_POSITION, components: 3, type: TYPE_FLOAT32 },
      { semantic: SEMANTIC_TEXCOORD0, components: 2, type: TYPE_FLOAT32 },
      { semantic: SEMANTIC_COLOR, components: 4, type: TYPE_FLOAT32 },
    ]);
    const material = new ShaderMaterial({
      uniqueName: 'EaselUi',
      attributes: {
        ui_place: SEMANTIC_POSITION,
        ui_uv: SEMANTIC_TEXCOORD0,
        ui_color: SEMANTIC_COLOR,
      },
      vertexGLSL,
      fragmentGLSL,
      vertexWGSL,
      fragmentWGSL,
    });
    material.name = 'Overlay UI';
    material.blendType = BLEND_PREMULTIPLIED;
    material.depthTest = false;
    material.depthWrite = false;
    material.cull = CULLFACE_NONE;
    material.update();
    this.material = material;
    // Every image of a draw call needs something, also those that it does not use.
    this.nothing = new Texture(device, {
      name: 'Overlay UI nothing',
      width: 1,
      height: 1,
      format: PIXELFORMAT_RGBA8,
      mipmaps: false,
      levels: [new Uint8Array(4).fill(255)],
    });
    this.makeRoom(64);
  }

  /** @param {{ width: number, height: number }} size - What it is drawn on. */
  update({ width, height }) {
    Object.assign(this, { width, height });
    this.frame++;
    let isSame = this.collect();
    this.findMasks();
    const changed = [];
    for (const part of this.order) {
      const { image, style, stencil, quads, isAlone, isLeftOut } = part;
      if (!this.refresh(part)) continue;
      changed.push(part);
      isSame &&=
        part.image === image &&
        part.style === style &&
        part.stencil === stencil &&
        part.quads === quads &&
        part.isAlone === isAlone &&
        part.isLeftOut === isLeftOut;
    }
    if (!isSame) this.arrange();
    else if (changed.length > 0) this.write(changed);
  }

  /** @returns Whether the same meshes are there as in the last frame, in the same order. */
  collect() {
    const { parts, sources } = this;
    const meshes = this.elements.meshInstances;
    let isSame = meshes.length === sources.length;
    for (let i = 0; i < meshes.length; i++) {
      const mesh = meshes[i];
      let part = parts.get(mesh);
      if (!part) parts.set(mesh, (part = new Part(mesh)));
      const { drawOrder, visible } = mesh;
      if (sources[i] !== part || part.drawOrder !== drawOrder || part.visible !== visible) {
        isSame = false;
      }
      Object.assign(part, { drawOrder, visible });
      sources[i] = part;
    }
    sources.length = meshes.length;
    if (!isSame) this.order = sources.filter((part) => part.visible).sort(byDrawOrder);
    return isSame;
  }

  /** Finds out which masks cut their content here, and which of them the engine has to draw. */
  findMasks() {
    const { drawnMasks, order } = this;
    drawnMasks.clear();
    const roundMasks = [];
    for (const { mesh } of order) {
      const element = elementOf(mesh);
      if (!element?.mask) continue;
      const shape = roundShapeOf(element);
      if (shape) roundMasks.push(element);
      if (!this.setCut(mesh, element, shape)) drawnMasks.add(outermostMask(element.entity));
    }
    // What is in a mask that is off is not to be seen, which the engine takes care of.
    for (const { mesh } of order) {
      for (let mask = elementOf(mesh)?.maskedBy; mask; mask = mask.element.maskedBy) {
        if (this.cuts.get(mask)?.frame !== this.frame) drawnMasks.add(outermostMask(mask));
      }
    }
    for (const { easelShape, entity } of roundMasks) {
      easelShape.look.drawMask(drawnMasks.has(outermostMask(entity)));
    }
  }

  /** @returns Whether the mask is a plain rectangle, all of which lets through what is in it. */
  setCut(mesh, { entity, _image: image }, shape) {
    const isPlain =
      this.kinds.get(mesh.material) === 'image' &&
      !dataOf(mesh, 'texture_opacityMap') &&
      dataOf(mesh, 'mesh_color')?.[3] >= 1 &&
      isFacing(mesh);
    if (!isPlain) return false;
    let cut = this.cuts.get(entity);
    if (!cut) this.cuts.set(entity, (cut = new Cut()));
    if (cut.frame === this.frame) return true; // The mesh that ends the mask.
    cut.frame = this.frame;
    const transform = mesh.node.getWorldTransform().data;
    const rectangle = image._defaultMesh;
    const { vertexBuffer } = rectangle;
    const state = [vertexBuffer.id, writesOf(vertexBuffer).value];
    for (const i of [0, 1, 4, 5, 12, 13]) state.push(transform[i]);
    if (shape) state.push(shape.version, this.width, this.height);
    if (isEqual(state, cut.state)) return true;
    const corners = shape
      ? maskEdge(shape, rectangle, this.pixelSize(transform))
      : cornersOf(rectangle);
    for (let i = 0; i < corners.length; i += 2) {
      const [x, y] = [corners[i], corners[i + 1]];
      corners[i] = transform[0] * x + transform[4] * y + transform[12];
      corners[i + 1] = transform[1] * x + transform[5] * y + transform[13];
    }
    cut.set(corners);
    cut.state = state;
    cut.version = ++this.versions;
    return true;
  }

  /** How large a pixel of the window is in the units of an Element. */
  pixelSize(transform) {
    const { width, height } = this;
    const x = Math.hypot(transform[0] * width, transform[1] * height) / 2;
    const y = Math.hypot(transform[4] * width, transform[5] * height) / 2;
    return 1 / Math.max(1e-6, Math.sqrt(x * y));
  }

  /** @returns Whether a part has changed since the last frame. If so, its corners are new. */
  refresh(part) {
    const { state } = this;
    const { mesh } = part;
    const element = elementOf(mesh);
    const color = dataOf(mesh, 'mesh_color');
    const kind = this.kinds.get(mesh.material);
    const hasDistances = kind === 'distances';
    const image = dataOf(mesh, hasDistances ? 'texture_msdfMap' : 'texture_emissiveMap') ?? null;
    const mask = element?.mask ? element.entity : (element?.maskedBy ?? null);
    const isCut = mask !== null && !this.drawnMasks.has(outermostMask(mask));
    const isLeftOut = isCut && element.mask;
    const isAlone =
      !isLeftOut &&
      (!element ||
        !kind ||
        !color ||
        Boolean(element.mask) ||
        (kind === 'sliced' && !dataOf(mesh, 'outerScale')) ||
        (hasDistances ? !image : (dataOf(mesh, 'texture_opacityMap') ?? null) !== image));
    const stencil = isCut || isAlone ? null : (mesh.stencilFront ?? null);
    const shape = element && kind !== 'sliced' ? shapeOf(element) : null;

    state.length = 0;
    let style = null;
    if (!isLeftOut && !isAlone) {
      const transform = mesh.node.getWorldTransform().data;
      state.push(isFacing(mesh) ? 1 : 0, color[0], color[1], color[2], color[3]);
      state.push(transform[0], transform[1], transform[4], transform[5]);
      state.push(transform[12], transform[13]);
      if (kind === 'sliced') {
        state.push(...dataOf(mesh, 'innerOffset'), ...dataOf(mesh, 'atlasRect'));
        state.push(...dataOf(mesh, 'outerScale'));
      } else {
        const { vertexBuffer, primitive } = mesh.mesh;
        state.push(vertexBuffer.id, writesOf(vertexBuffer).value);
        state.push(primitive[0].base, primitive[0].count);
      }
      if (shape) state.push(shape.version, this.width, this.height);
      for (let next = isCut ? mask : null; next; next = next.element.maskedBy) {
        state.push(this.cuts.get(next).version);
      }
      if (hasDistances) {
        const start = state.length;
        addStyle(state, mesh, image, element.shadowSoftness ?? 0);
        style = state.slice(start);
        if (isEqual(style, part.style)) style = part.style;
      }
    }
    const isSame =
      part.kind === kind &&
      part.image === image &&
      part.stencil === stencil &&
      part.isAlone === isAlone &&
      part.isLeftOut === isLeftOut &&
      isEqual(part.state, state);
    if (isSame) return false;
    Object.assign(part, { kind, image, style, stencil, isAlone, isLeftOut, quads: 0 });
    part.state = state.slice();
    part.borderFrom = Infinity;
    // What is seen from behind or is fully transparent is not there.
    if (state[0] !== 1 || !(shape || color[3] > 0)) return true;
    const pixel =
      shape && kind === 'image' ? this.pixelSize(mesh.node.getWorldTransform().data) : 0;
    if (!this.findSides(part, isCut ? mask : null, pixel / 2)) return true;
    if (shape) this.makeShape(part, shape, color, pixel);
    else this.makeCorners(part, color);
    return true;
  }

  /**
   * Finds the sides of masks that go through a part.
   * @param {number} margin - How far it can go beyond its rectangle.
   * @returns Whether there is any of it to be seen: in the window, and in all of its masks.
   */
  findSides({ mesh, kind }, mask, margin) {
    const { data } = mesh.node.getWorldTransform();
    const { center, halfExtents } = mesh.mesh.aabb;
    let [x, y] = [center.x, center.y];
    let [halfX, halfY] = [halfExtents.x + margin, halfExtents.y + margin];
    if (kind === 'sliced') {
      [x, y] = [0, 0];
      [halfX, halfY] = dataOf(mesh, 'outerScale').map((size) => size / 2);
    }
    // Its middle in the window, and how far it goes from there along each of its own directions.
    const middleX = data[0] * x + data[4] * y + data[12];
    const middleY = data[1] * x + data[5] * y + data[13];
    const [rightX, rightY] = [data[0] * halfX, data[1] * halfX];
    const [upX, upY] = [data[4] * halfY, data[5] * halfY];
    if (Math.abs(middleX) - Math.abs(rightX) - Math.abs(upX) >= 1) return false;
    if (Math.abs(middleY) - Math.abs(rightY) - Math.abs(upY) >= 1) return false;
    this.sides.length = 0;
    for (let next = mask; next; next = next.element.maskedBy) {
      const { isEmpty, sides } = this.cuts.get(next);
      if (isEmpty) return false;
      for (let i = 0; i < sides.length; i += 3) {
        const [a, b] = [sides[i], sides[i + 1]];
        const distance = a * middleX + b * middleY + sides[i + 2];
        const reach = Math.abs(a * rightX + b * rightY) + Math.abs(a * upX + b * upY);
        if (distance + reach <= TOLERANCE) return false;
        if (distance - reach < -TOLERANCE) this.sides.push(a, b, sides[i + 2]);
      }
    }
    return true;
  }

  /** Makes the corners of an image or a text with round corners, a border or a gradient. */
  makeShape(part, shape, color, pixel) {
    const { mesh, kind } = part;
    this.point = COLORED_POINT;
    if (kind === 'image') this.makeOutline(part, shape, color, pixel);
    else {
      const { start, end } = shape.colors(color);
      const along = letterGradient(elementOf(mesh), mesh) ?? (() => 0);
      this.makeCorners(part, color, (letter, x, y) => mixColors(start, end, along(letter, x, y)));
    }
    this.point = POINT;
  }

  makeOutline(part, shape, color, pixel) {
    const { mesh } = part;
    const { vertexBuffer } = mesh.mesh;
    const from = [shape.version, vertexBuffer.id, writesOf(vertexBuffer).value, ...color];
    // While it turns, the size of a pixel is not always exactly the same.
    const isSame =
      part.outline &&
      Math.abs(part.outline.pixel / pixel - 1) < 0.01 &&
      isEqual(part.outline.from, from);
    if (!isSame) part.outline = { from, pixel, ...cutShape(shape, mesh.mesh, color, pixel) };
    if (this.sides.length === 0) return part.addOutline(mesh.node.getWorldTransform());
    const { list, borderFrom } = part.outline;
    for (let at = 0, quad = 0; at < list.length; quad++) {
      if (quad === borderFrom) part.borderFrom = part.quads;
      this.polygon.length = 0;
      for (let corner = 0; corner < 4; corner++, at += SHAPE_CORNER) {
        this.addPoint(mesh, list[at], list[at + 1], list[at + 2], list[at + 3]);
        this.polygon.push(list[at + 4], list[at + 5], list[at + 6], list[at + 7]);
      }
      this.addQuad(part, null);
    }
  }

  /** @param {(letter: number, x: number, y: number) => number[]} [colorAt] - For a text with a gradient. */
  makeCorners(part, color, colorAt) {
    const { mesh } = part;
    if (part.kind === 'sliced') {
      const inner = dataOf(mesh, 'innerOffset');
      const [left, bottom, width, height] = dataOf(mesh, 'atlasRect');
      const [outerX, outerY] = dataOf(mesh, 'outerScale');
      const x = [-outerX / 2, (inner[0] - outerX) / 2, (outerX - inner[2]) / 2, outerX / 2];
      const y = [-outerY / 2, (inner[1] - outerY) / 2, (outerY - inner[3]) / 2, outerY / 2];
      const u = [0, inner[0] / 2, 1 - inner[2] / 2, 1].map((at) => left + at * width);
      const v = [0, inner[1] / 2, 1 - inner[3] / 2, 1].map((at) => 1 - (bottom + at * height));
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          if (x[i] === x[i + 1] || y[j] === y[j + 1]) continue;
          this.polygon.length = 0;
          this.addPoint(mesh, x[i], y[j], u[i], v[j]);
          this.addPoint(mesh, x[i + 1], y[j], u[i + 1], v[j]);
          this.addPoint(mesh, x[i + 1], y[j + 1], u[i + 1], v[j + 1]);
          this.addPoint(mesh, x[i], y[j + 1], u[i], v[j + 1]);
          this.addQuad(part, color);
        }
      }
      return;
    }
    const { data, size, place, uv } = readCorners(mesh.mesh);
    const isText = part.kind !== 'image';
    // Texts have a rectangle of 4 corners and 6 indices for each letter. An image is a strip.
    const { base, count } = mesh.mesh.primitive[0];
    const first = isText ? base / 6 : 0;
    const last = isText ? (base + count) / 6 : 1;
    // All shadows come before the first letter, so that none falls on a letter.
    for (const pass of part.style?.[SOFTNESS] > 0 ? [SHADOW_PASS, 0] : [0]) {
      for (let quad = first; quad < last; quad++) {
        this.polygon.length = 0;
        for (const corner of isText ? [0, 1, 2, 3] : [2, 0, 1, 3]) {
          const at = (quad * 4 + corner) * size;
          const [x, y] = [data[at + place], data[at + place + 1]];
          this.addPoint(mesh, x, y, data[at + uv] + pass, data[at + uv + 1]);
          if (colorAt) this.polygon.push(...colorAt(quad, x, y));
        }
        this.addQuad(part, colorAt ? null : color);
      }
    }
  }

  /** Adds a corner to the polygon, at its place in the window, which goes from -1 to 1. */
  addPoint(mesh, x, y, u, v) {
    const { data } = mesh.node.getWorldTransform();
    this.polygon.push(
      data[0] * x + data[4] * y + data[12],
      data[1] * x + data[5] * y + data[13],
      u,
      v,
    );
  }

  /** Adds the polygon to a part, without what is outside of the window or of its masks. */
  addQuad(part, color) {
    const { polygon, sides } = this;
    let [left, right, bottom, top] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < polygon.length; i += this.point) {
      left = Math.min(left, polygon[i]);
      right = Math.max(right, polygon[i]);
      bottom = Math.min(bottom, polygon[i + 1]);
      top = Math.max(top, polygon[i + 1]);
    }
    if (!(right > -1 && left < 1 && top > -1 && bottom < 1)) return;
    if (left === right || bottom === top) return; // a space
    for (let side = 0; side < sides.length; side += 3) {
      this.cutOff(sides[side], sides[side + 1], sides[side + 2]);
      if (this.polygon.length === 0) return;
    }
    part.add(this.polygon, this.polygon.length / this.point, color);
  }

  /** Leaves of the polygon what is on one side of a line. */
  cutOff(a, b, c) {
    const { polygon, spare, point } = this;
    const count = polygon.length;
    const distance = (i) => a * polygon[i] + b * polygon[i + 1] + c;
    let isWhole = true;
    for (let i = 0; i < count; i += point) isWhole &&= distance(i) >= 0;
    if (isWhole) return;
    spare.length = 0;
    for (let i = 0; i < count; i += point) {
      const next = (i + point) % count;
      const [here, there] = [distance(i), distance(next)];
      if (here >= 0) for (let k = 0; k < point; k++) spare.push(polygon[i + k]);
      if (here < 0 === there < 0) continue;
      const part = here / (here - there);
      for (let k = 0; k < point; k++) {
        spare.push(polygon[i + k] + (polygon[next + k] - polygon[i + k]) * part);
      }
    }
    [this.polygon, this.spare] = [spare, polygon];
  }

  /** Makes the list and the draw calls again. */
  arrange() {
    const draws = [];
    let batch = null;
    let quads = 0;
    let count = 0;
    for (const part of this.order) {
      if (part.isAlone) {
        draws.push(part.mesh);
        batch = null;
        continue;
      }
      if (part.quads === 0) continue;
      const { image, style, stencil } = part;
      if (
        !batch ||
        batch.stencil?.ref !== stencil?.ref ||
        (image && !batch.images.includes(image) && batch.images.length === IMAGES) ||
        (style && !hasStyle(batch, style) && batch.styles.length === STYLES)
      ) {
        batch = this.batches[count] ??= { mesh: this.createBatch(), images: [], styles: [] };
        count++;
        batch.images.length = batch.styles.length = 0;
        Object.assign(batch, { stencil, start: quads, quads: 0 });
        batch.mesh.drawOrder = part.drawOrder;
        batch.mesh.stencilFront = batch.mesh.stencilBack = stencil;
        draws.push(batch.mesh);
      }
      part.start = quads;
      part.slot = image ? placeIn(batch.images, (other) => other === image, image) : PLAIN;
      if (style) {
        const place = placeIn(batch.styles, (other) => isEqual(other, style), style);
        part.slot += (place + 1) * IMAGES;
      }
      quads += part.quads;
      batch.quads += part.quads;
    }
    if (quads > this.capacity) this.makeRoom(quads);
    for (const { mesh, images, styles, start, quads: length } of this.batches.slice(0, count)) {
      Object.assign(mesh.mesh.primitive[0], { base: start * 6, count: length * 6 });
      styles.forEach((style, i) => dataOf(mesh, 'ui_styles[0]').set(style, i * STYLE));
      for (let i = 0; i < IMAGES; i++) mesh.setParameter(`ui_image${i}`, images[i] ?? this.nothing);
    }
    // Later ones must not keep an image that nothing shows any more.
    for (const { mesh, images } of this.batches.slice(count)) {
      images.length = 0;
      for (let i = 0; i < IMAGES; i++) mesh.setParameter(`ui_image${i}`, this.nothing);
    }
    this.write(this.order);
    const { drawn, shown } = this;
    if (draws.length === shown.length && draws.every((mesh, i) => mesh === shown[i])) return;
    drawn.removeMeshInstances(shown, true);
    drawn.addMeshInstances(draws, true);
    this.shown = draws;
  }

  /** Writes parts to their places in the list, and sends as much of it as has changed. */
  write(parts) {
    let from = Infinity;
    let to = 0;
    for (const part of parts) {
      if (part.isAlone || part.quads === 0) continue;
      const { corners, start, slot } = part;
      const length = part.quads * QUAD;
      const border = Math.min(length, part.borderFrom * QUAD);
      for (let at = 2; at < border; at += CORNER) corners[at] = slot;
      for (let at = border + 2; at < length; at += CORNER) corners[at] = PLAIN;
      this.list.set(corners.subarray(0, length), start * QUAD);
      from = Math.min(from, start * QUAD);
      to = Math.max(to, start * QUAD + length);
    }
    if (to > 0) this.vertexBuffer.unlock(from * 4, (to - from) * 4);
  }

  createBatch() {
    const { app, material, node, vertexBuffer, indexBuffer } = this;
    const mesh = new Mesh(app.graphicsDevice);
    mesh.vertexBuffer = vertexBuffer;
    mesh.indexBuffer[0] = indexBuffer;
    Object.assign(mesh.primitive[0], { type: PRIMITIVE_TRIANGLES, indexed: true });
    const instance = new MeshInstance(mesh, material, node);
    instance.name = 'Overlay UI';
    instance.setParameter('ui_styles[0]', new Float32Array(STYLES * STYLE));
    instance.cull = false;
    instance.pick = false;
    return instance;
  }

  /** Makes the list longer, for all draw calls, as they share it. */
  makeRoom(quads) {
    const device = this.app.graphicsDevice;
    this.vertexBuffer?.destroy();
    this.indexBuffer?.destroy();
    this.capacity = Math.max(quads, this.capacity * 2);
    const corners = this.capacity * 4;
    this.vertexBuffer = new VertexBuffer(device, this.format, corners, { usage: BUFFER_DYNAMIC });
    this.list = new Float32Array(this.vertexBuffer.lock());
    const isLong = corners > 65_536;
    const indices = new (isLong ? Uint32Array : Uint16Array)(this.capacity * 6);
    for (let quad = 0; quad < this.capacity; quad++) {
      indices.set(
        [0, 1, 2, 0, 2, 3].map((corner) => quad * 4 + corner),
        quad * 6,
      );
    }
    this.indexBuffer = new IndexBuffer(
      device,
      isLong ? INDEXFORMAT_UINT32 : INDEXFORMAT_UINT16,
      indices.length,
      undefined,
      indices.buffer,
    );
    for (const { mesh } of this.batches) {
      mesh.mesh.vertexBuffer = this.vertexBuffer;
      mesh.mesh.indexBuffer[0] = this.indexBuffer;
    }
  }
}

/** The round corners of a mask, which are all that a mask can have. */
function roundShapeOf(element) {
  const shape = shapeOf(element);
  return shape?.isRound ? shape : null;
}

/** The x and y of the corners of an image, one after another around it. */
function cornersOf(mesh) {
  const { data, size, place } = readCorners(mesh);
  return [2, 0, 1, 3].flatMap((i) => [data[i * size + place], data[i * size + place + 1]]);
}

/** The place of something in a list, to which it is added if it is not there yet. */
function placeIn(list, isIt, item) {
  const place = list.findIndex(isIt);
  return place < 0 ? list.push(item) - 1 : place;
}

const hasStyle = ({ styles }, style) => styles.some((other) => isEqual(other, style));

/** The Element that a mesh is of, which hangs below its entity. Scripts can add other meshes. */
function elementOf(mesh) {
  return mesh.node.parent?.element ?? null;
}

function outermostMask(mask) {
  let outermost = mask;
  while (outermost.element.maskedBy) outermost = outermost.element.maskedBy;
  return outermost;
}

/** Whether its front is to be seen, as the engine finds out from its triangles. */
function isFacing({ node }) {
  const { data } = node.getWorldTransform();
  return (data[0] * data[5] - data[1] * data[4]) * node.worldScaleSign > 0;
}
