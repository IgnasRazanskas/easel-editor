// @vitest-environment jsdom
import {
  type AppBase,
  Application,
  Entity,
  type Mesh,
  type MeshInstance,
  NullGraphicsDevice,
  Sprite,
  SPRITE_RENDERMODE_SLICED,
  StandardMaterial,
  Texture,
  TextureAtlas,
  Vec2,
  Vec4,
} from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  addElement,
  addScreen,
  overlayUi,
  settleUi,
} from '../../projects/template/src/easel/world-ui.js';

/** The numbers of a corner: x, y, image, u, v, red, green, blue, opacity. Rectangles have four. */
const CORNER = 9;

let app: AppBase;
let screen: Entity;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  const canvas = document.createElement('canvas');
  const graphicsDevice = new NullGraphicsDevice(canvas);
  app = new Application(canvas, { graphicsDevice });
  screen = add(null, 'Hud', (entity) =>
    addScreen(entity, { space: 'overlay', resolution: [200, 100] }),
  );
  screen.screen!.resolution = new Vec2(200, 100);
});

afterEach(() => {
  app.destroy();
  vi.restoreAllMocks();
});

function add(parent: Entity | null, name: string, fill: (entity: Entity) => void): Entity {
  const entity = new Entity(name, app);
  (parent ?? app.root).addChild(entity);
  fill(entity);
  return entity;
}
const image = (name: string, x: number, data: object = {}, parent = screen): Entity =>
  add(parent, name, (entity) => {
    entity.setLocalPosition(x, 0, 0);
    addElement(entity, { width: 20, height: 20, ...data });
  });
const texture = (): Texture =>
  new Texture(app.graphicsDevice, { width: 8, height: 8, mipmaps: false });

/** Draws a frame, and tells the draw calls of the UI: the numbers of their rectangles, or a name. */
function draw(): (number | string)[] {
  const { camera } = overlayUi(app);
  app.systems.fire('postUpdate', 0);
  app.fire('prerender');
  app.root.syncHierarchy();
  app.scene.fire('precull', camera);
  return batches().map((mesh) =>
    mesh.name === 'Overlay UI' ? mesh.mesh.primitive[0]!.count / 6 : mesh.name,
  );
}
/** The types of the engine leave out the name. */
type Draw = MeshInstance & { name: string; mesh: Mesh };
const batches = (): Draw[] =>
  app.scene.layers.getLayerByName('Overlay UI Batches')!.meshInstances as Draw[];
const buffer = () => batches().find(({ name }) => name === 'Overlay UI')!.mesh.vertexBuffer;

/** Where a rectangle of the list is, in units of the screen from its middle, and its other numbers. */
function rectangle(index: number) {
  const list = new Float32Array(buffer().lock() as ArrayBuffer);
  const corners = Array.from({ length: 4 }, (_, i) =>
    Array.from(list.slice((index * 4 + i) * CORNER, (index * 4 + i + 1) * CORNER)),
  );
  const range = (at: number, scale: number) => {
    // Without a zero below zero.
    const values = corners.map((corner) => Math.round(corner[at]! * scale * 100) / 100 + 0);
    return [Math.min(...values), Math.max(...values)];
  };
  const [, , slot, , , ...color] = corners[0]!;
  return { x: range(0, 100), y: range(1, 50), u: range(3, 1), v: range(4, 1), slot, color };
}

/** Every letter is as wide as the font is high. */
function font(type = 'bitmap'): object {
  const letter = { x: 0, y: 0, width: 32, height: 32, xadvance: 32, xoffset: 0, yoffset: 0 };
  const space = { ...letter, width: 0, height: 0 };
  const chars = Object.fromEntries(
    Object.entries({ A: letter, B: letter, ' ': space }).map(([name, size]) => [
      name,
      { ...size, scale: 1, range: 16, map: 0 },
    ]),
  );
  const data = { info: { maps: [{ width: 64, height: 64 }] }, chars };
  return { type, intensity: 0, data, textures: [texture()], on: vi.fn(), off: vi.fn() };
}

it('draws images, 9-patches and texts with one draw call, and sends only what changes', () => {
  const red = image('Red', -50, { color: [1, 0, 0, 0.5] });
  const pictured = image('Pictured', 0);
  pictured.element!.texture = texture();
  const atlas = new TextureAtlas();
  atlas.texture = texture();
  const [rect, border] = [new Vec4(0, 0, 8, 8), new Vec4(2, 2, 2, 2)];
  atlas.frames = { 0: { rect, border, pivot: new Vec2(0.5, 0.5) } };
  image('Panel', 50).element!.sprite = new Sprite(app.graphicsDevice, {
    atlas,
    frameKeys: ['0'],
    pixelsPerUnit: 1,
    renderMode: SPRITE_RENDERMODE_SLICED,
  });
  const label = image('Label', 0, { kind: 'text', text: 'AB', fontSize: 10 });
  label.element!.font = font() as never;

  expect(draw()).toEqual([1 + 1 + 9 + 2]);
  expect(rectangle(0)).toMatchObject({ x: [-60, -40], y: [-10, 10], slot: -1 });
  expect(rectangle(0).color).toEqual([1, 0, 0, 0.5]);
  expect(rectangle(1)).toMatchObject({ x: [-10, 10], u: [0, 1], v: [0, 1], slot: 0 });
  // The corner of the panel keeps its size, and the middle gets the rest.
  expect(rectangle(2)).toMatchObject({ x: [40, 42], u: [0, 0.25], slot: 1 });
  expect(rectangle(6)).toMatchObject({ x: [42, 58], y: [-8, 8], u: [0.25, 0.75], slot: 1 });
  expect(rectangle(11).slot).toBe(2);

  const send = vi.spyOn(buffer(), 'unlock');
  expect(draw()).toEqual([13]);
  expect(send).not.toHaveBeenCalled();

  pictured.element!.width = 40;
  expect(draw()).toEqual([13]);
  const bytes = 4 * CORNER * 4;
  expect(send.mock.calls).toEqual([[bytes, bytes]]);
  expect(rectangle(1)).toMatchObject({ x: [-20, 20], slot: 0 });

  red.enabled = false;
  label.element!.text = 'A';
  expect(draw()).toEqual([1 + 9 + 1]);
  expect(rectangle(0)).toMatchObject({ x: [-20, 20], slot: 0 });
});

it('needs another draw call for a ninth image, and lets the engine draw what has its own material', () => {
  const images = Array.from({ length: 10 }, (_, i) => image(`Image ${i}`, i));
  for (const { element } of images) element!.texture = texture();
  expect(draw()).toEqual([8, 2]);

  // Like one atlas for all.
  const shared = texture();
  for (const { element } of images) element!.texture = shared;
  expect(draw()).toEqual([10]);

  images[4]!.element!.material = new StandardMaterial();
  expect(draw()).toEqual([4, 'ImageElement: Image 4', 5]);
  images[4]!.destroy();
  expect(draw()).toEqual([9]);
});

it('leaves out what is not to be seen', () => {
  image('Clear', 0, { color: [1, 1, 1, 0] });
  image('Outside', 150);
  image('From behind', 0).setLocalEulerAngles(0, 180, 0);
  expect(draw()).toEqual([]);
  image('Mirrored', 0).setLocalScale(-1, 1, 1);
  expect(draw()).toEqual([1]);
});

it('cuts off what is outside of plain masks, without draw calls for them', () => {
  const outer = image('Outer', 0, { width: 60, mask: true });
  const inner = image('Inner', 20, { width: 40, height: 60, mask: true }, outer);
  const row = image('Row', 0, { width: 100, height: 60 }, inner);
  image('Far away', 90, {}, inner);
  expect(draw()).toEqual([1]);
  // From the left of the inner one to the right of the outer one, which is less high.
  expect(rectangle(0)).toMatchObject({ x: [0, 30], y: [-10, 10] });

  outer.element!.width = 50;
  row.translateLocal(-40, 0, 0);
  expect(draw()).toEqual([1]);
  expect(rectangle(0)).toMatchObject({ x: [0, 25] });
  row.translateLocal(-60, 0, 0);
  expect(draw()).toEqual([]);

  // A mask that stands on its tip leaves eight corners of what is as large as it and upright.
  outer.destroy();
  const tip = image('Tip', 0, { mask: true });
  tip.setLocalEulerAngles(0, 0, 45);
  const inTip = image('In tip', 0, {}, tip);
  inTip.setLocalEulerAngles(0, 0, -45);
  expect(draw()).toEqual([3]);
});

it('draws texts with outlines and shadows of their own with one draw call', () => {
  const letters = font('msdf');
  const text = (name: string, data: object = {}): Entity => {
    const entity = image(name, 0, { kind: 'text', text: 'A B', fontSize: 10, ...data });
    entity.element!.font = letters as never;
    return entity;
  };
  const red = text('Red', { outlineThickness: 0.5, outlineColor: [1, 0, 0, 0.8] });
  text('Plain', { outlineColor: [0, 1, 0, 1], shadowColor: [0, 1, 0, 1] });
  const alike = text('Alike', { outlineThickness: 0.5, outlineColor: [1, 0, 0, 0.8] });
  const shadow = text('Shadow', { shadowOffset: [1, 0.5], shadowColor: [0, 0, 1, 1] });
  image('Panel', 0);
  // The space is not there. Behind the numbers of the images come those of the first style, and so on.
  const slots = () => [0, 2, 4, 6, 8].map((quad) => rectangle(quad).slot);
  expect(draw()).toEqual([4 * 2 + 1]);
  expect(slots()).toEqual([8, 16, 8, 24, -1]);
  const styles = () => {
    const { data } = batches()[0]!.getParameter('ui_styles[0]') as { data: Float32Array };
    const all = Array.from(data);
    return [0, 1, 2].map((i) =>
      all.slice(i * 16, (i + 1) * 16).map((n) => Math.round(n * 1e4) / 1e4 + 0),
    );
  };
  // Thickness, edge and range, the offset of the shadow, and the colors of what there is.
  const range = [0.5, 2, 2]; // 16 of the 8 pixels of the texture
  const none = [0, 0, 0, 0];
  expect(styles()).toEqual([
    [0.1, ...range, ...none, 1, 0, 0, 0.8, ...none],
    [0, ...range, ...none, ...none, ...none],
    [0, ...range, 0.005, -0.0025, 0, 0, ...none, 0, 0, 1, 1],
  ]);

  shadow.element!.shadowSoftness = 0.5;
  shadow.element!.shadowOffset = new Vec2(0, 0);
  // Its shadows and then its letters. Where the image is read tells which is which.
  expect(draw()).toEqual([5 * 2 + 1]);
  expect([6, 7, 8, 9].map((quad) => rectangle(quad).u[0]! >= 2)).toEqual([
    true,
    true,
    false,
    false,
  ]);
  expect(styles()[2]).toEqual([0, ...range, 0, 0, 0.5, 0, ...none, 0, 0, 1, 1]);

  shadow.element!.shadowSoftness = 0;
  shadow.element!.shadowOffset = new Vec2(1, 0.5);
  alike.element!.outlineThickness = 1;
  expect(draw()).toEqual([4 * 2 + 1]);
  expect(slots()).toEqual([8, 16, 24, 32, -1]);
  expect(styles()[2]![0]).toBe(0.2);

  // More than one draw call has room for.
  for (let i = 0; i < 14; i++) text(`More ${i}`, { outlineThickness: (i + 1) / 100 });
  expect(draw()).toEqual([4 * 2 + 1 + 12 * 2, 2 * 2]);
  red.element!.opacity = 0;
  expect(draw()).toEqual([3 * 2 + 1 + 13 * 2, 1 * 2]);
});

it('has the engine draw masks with an image, and what is in them together', () => {
  image('Before', -50);
  const round = image('Round', 0, { mask: true });
  round.element!.texture = texture();
  image('First', 0, {}, round);
  const square = image('Square', 0, { mask: true }, round);
  image('Second', 0, {}, square);
  image('After', 50);
  const masks = (name: string) => [`ImageElement: ${name}`, `Unmask: ${name}`];
  const [start, end] = masks('Round');
  const [startInner, endInner] = masks('Square');
  expect(draw()).toEqual([1, start, 1, startInner, 1, endInner, end, 1]);
  expect(batches().map(({ stencilFront }) => stencilFront?.ref ?? null)).toEqual([
    null,
    1,
    1,
    1,
    2,
    2,
    1,
    null,
  ]);

  round.element!.texture = null as never;
  expect(draw()).toEqual([4]);
  // As it was: without the mask itself, nothing in it is to be seen.
  round.element!.enabled = false;
  expect(draw()).toEqual([1, 1, startInner, 1, endInner, 1]);
});

it('draws round corners, borders and gradients in the same draw call as all others', () => {
  image('Before', -50);
  const round = image('Round', 0, {
    cornerRadius: [4, 4, 4, 4],
    borderWidth: 2,
    borderColor: [1, 0, 0, 1],
  });
  round.element!.texture = texture();
  image('Gradient', 50, { gradient: 'horizontal', gradientColor: [0, 0, 0, 0] });
  const label = image('Label', 50, {
    kind: 'text',
    text: 'AB',
    fontSize: 10,
    gradient: 'vertical',
  });
  label.element!.font = { ...font('msdf'), reach: () => [32, 0] } as never;
  const [count, ...others] = draw();
  expect(others).toEqual([]);
  const all = Array.from({ length: count as number }, (_, i) => rectangle(i));

  // Its image is behind the border, which has none.
  const isBorder = ({ color }: (typeof all)[number]) => color.slice(0, 3).join() === '1,0,0';
  const border = all.findIndex(isBorder);
  expect(all.slice(1, border).every(({ slot }) => slot === 0)).toBe(true);
  expect(all.slice(border, -3).every((part) => isBorder(part) && part.slot === -1)).toBe(true);
  expect(all.at(-3)).toMatchObject({ x: [40, 60], y: [-10, 10], slot: -1, color: [1, 1, 1, 1] });
  // The first corner of a letter is at its bottom.
  expect(all.at(-1)!.color).toEqual([0, 0, 0, 1]);

  const send = vi.spyOn(buffer(), 'unlock');
  expect(draw()).toEqual([count]);
  expect(send).not.toHaveBeenCalled();
  round.translateLocal(1, 0, 0);
  expect(draw()).toEqual([count]);
  expect(send).toHaveBeenCalledOnce();
  expect(rectangle(border - 1).x[1]).toBeCloseTo(all[border - 1]!.x[1]! + 1);

  round.element!.cornerRadius = 0;
  round.element!.borderWidth = 0;
  expect(draw()).toEqual([1 + 1 + 1 + 2]);
  expect(rectangle(1)).toMatchObject({ x: [-9, 11], u: [0, 1], v: [0, 1], slot: 0 });
});

it('cuts what is in a mask with round corners, without draw calls for the mask', () => {
  const mask = image('Mask', 0, { mask: true, cornerRadius: [10, 0, 0, 0] });
  const inside = image('Inside', 5, { width: 10 }, mask);
  image('Outside', -9, { width: 2, height: 2, pivot: [0.5, 0], anchor: [0.5, 1, 0.5, 1] }, mask);
  expect(draw()).toEqual([1]);
  expect(rectangle(0)).toMatchObject({ x: [0, 10], y: [-10, 10] });
  inside.setLocalPosition(-5, 0, 0);
  expect((draw()[0] as number) > 1).toBe(true);
  // An image that the mask has makes the engine draw it, with the same corners.
  mask.element!.texture = texture();
  expect(draw()).toEqual(['ImageElement: Mask', 2, 'Unmask: Mask']);
  expect(batches()[0]!.mesh.primitive[0]!.count).toBeGreaterThan(6);
});

it('draws the same for a picture that is taken between two frames, in its size', () => {
  const eye = add(null, 'Picture', (entity) =>
    entity.addComponent('camera', { layers: overlayUi(app).camera.layers }),
  );
  const take = () => {
    settleUi(app);
    app.root.syncHierarchy();
    app.scene.fire('precull', eye.camera);
  };
  const mask = image('Mask', 0, { mask: true });
  image('In mask', 0, { width: 60 }, mask);
  const panel = image('Panel', 60, { color: [1, 0, 0, 1], cornerRadius: [5, 5, 5, 5] });
  const label = image('Label', 0, { width: 4, height: 4 }, panel);
  take();
  expect(rectangle(0)).toMatchObject({ x: [-10, 10] });
  const count = batches()[0]!.mesh.primitive[0]!.count / 6;
  expect(rectangle(count - 1)).toMatchObject({ x: [58, 62], color: [1, 1, 1, 1] });

  // As when it changes in the editor: there is another one, which is still above its panel.
  label.removeComponent('element');
  addElement(label, { width: 6, height: 4 });
  take();
  expect(rectangle(count - 1)).toMatchObject({ x: [57, 63] });
  // While the app draws no frame of its own, what waits for one does not get more with each picture.
  const { _callbacks: waiting } = app as unknown as { _callbacks: Map<string, unknown[]> };
  const before = waiting.get('prerender')!.length;
  for (const mode of [true, false, true]) {
    mask.element!.mask = mode;
    label.reparent(mode ? mask : panel);
    take();
  }
  expect(waiting.get('prerender')).toHaveLength(before);
});

it('leaves the engine alone while it looks for what casts a shadow, which is without a camera', () => {
  image('Panel', 0);
  expect(draw()).toEqual([1]);
  expect(() => app.scene.fire('precull', null)).not.toThrow();
});
