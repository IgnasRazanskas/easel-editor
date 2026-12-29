// @vitest-environment jsdom
import {
  type AppBase,
  Application,
  Color,
  type ElementComponent,
  Entity,
  type Mesh,
  type MeshInstance,
  NullGraphicsDevice,
  Texture,
} from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { addElement, addScreen } from '../../projects/template/src/easel/world-ui.js';

interface Shape {
  colors(color: number[]): Record<'start' | 'end' | 'border', number[]>;
}
interface Shapes {
  SHAPE_CORNER: number;
  shapeOf: (element: ElementComponent) => Shape | null;
  cutShape: (
    shape: Shape,
    mesh: Mesh | null,
    color: number[],
    pixel: number,
  ) => { list: number[]; borderFrom: number };
}

// Plain JavaScript without types, as Vite serves it to the game.
const [shapes] = Object.values(
  import.meta.glob<Shapes>('../../projects/template/src/easel/ui-shapes.js', { eager: true }),
);
const { SHAPE_CORNER, cutShape, shapeOf } = shapes!;

let app: AppBase;
let screen: Entity;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  screen = new Entity('Sign', app);
  app.root.addChild(screen);
  addScreen(screen, { resolution: [200, 100] });
});

afterEach(() => {
  app.destroy();
  vi.restoreAllMocks();
});

/** An image in the world, 20 units wide and high around the middle of its entity. */
function image(data: object = {}): ElementComponent {
  const entity = new Entity('Image', app);
  screen.addChild(entity);
  addElement(entity, { width: 20, height: 20, ...data });
  return entity.element!;
}

/** What the engine draws of an image. */
function drawn(element: ElementComponent): MeshInstance {
  const { _image: image } = element as unknown as { _image: { _renderable: object } };
  return (image._renderable as { meshInstance: MeshInstance }).meshInstance;
}

/** The rectangles of a shape, each with the numbers of its four corners. */
function cut(element: ElementComponent, pixel: number) {
  const { mesh } = drawn(image());
  const { r, g, b } = element.color;
  const color = [r, g, b, element.opacity];
  const { list, borderFrom } = cutShape(shapeOf(element)!, mesh, color, pixel);
  const corners = Array.from({ length: list.length / SHAPE_CORNER }, (_, i) =>
    list.slice(i * SHAPE_CORNER, (i + 1) * SHAPE_CORNER),
  );
  const rectangles = Array.from({ length: corners.length / 4 }, (_, i) =>
    corners.slice(i * 4, (i + 1) * 4),
  );
  return { inside: rectangles.slice(0, borderFrom), border: rectangles.slice(borderFrom) };
}
const farthest = (rectangles: number[][][], at = 0) =>
  Math.max(...rectangles.flat().map((corner) => Math.abs(corner[at]!)));

it('leaves Elements without any of it to the engine', () => {
  const plain = image();
  const { mesh, material } = drawn(plain);
  plain.cornerRadius = 0;
  plain.gradient = 'none';
  expect((plain as unknown as { easelShape: unknown }).easelShape).toBeNull();
  expect([plain.cornerRadius, plain.borderWidth]).toEqual([[0, 0, 0, 0], 0]);

  // And one that has no more of it.
  plain.cornerRadius = 4;
  expect(drawn(plain).mesh).not.toBe(mesh);
  expect(plain.cornerRadius).toEqual([4, 4, 4, 4]);
  plain.cornerRadius = [0, 0, 0, 0];
  expect(shapeOf(plain)).toBeNull();
  expect(drawn(plain)).toMatchObject({ mesh, material });
});

it('makes corners round, and as small as they have to be', () => {
  const inCorner = (radius: number | number[], x: number, y: number) => {
    const { inside } = cut(image({ cornerRadius: [radius].flat() }), 0);
    return inside.flat().filter((corner) => corner[0]! * x > 9.99 && corner[1]! * y > 9.99).length;
  };
  const oneRound = [5, 0, 0, 0];
  expect(inCorner(oneRound, -1, 1)).toBe(0);
  expect(inCorner(oneRound, 1, 1)).toBeGreaterThan(0);
  // A circle: every point of it is as far from the middle.
  const { inside } = cut(image({ cornerRadius: [999, 999, 999, 999] }), 0);
  for (const [x, y] of inside.flat()) expect(Math.hypot(x!, y!)).toBeCloseTo(10);
});

it('draws a border inward from the edge, which fades out over a pixel', () => {
  const element = image({ borderWidth: 3, borderColor: [1, 0, 0, 0.5] });
  const sharp = cut(element, 0);
  expect(farthest(sharp.inside)).toBe(7);
  expect(farthest(sharp.border)).toBe(10);
  expect(sharp.border.flat().every((corner) => corner.slice(4).join() === '1,0,0,0.5')).toBe(true);
  const smooth = cut(element, 1);
  expect(farthest(smooth.border)).toBe(10.5);
  const outermost = smooth.border.flat().filter((corner) => Math.abs(corner[0]!) === 10.5);
  expect(outermost.every((corner) => corner[7] === 0)).toBe(true);

  // Only a border: nothing is drawn in it.
  element.opacity = 0;
  element.borderColor = [0, 1, 0, 1] as never;
  expect(cut(element, 1).inside).toEqual([]);
  expect(cut(element, 1).border.length).toBeGreaterThan(0);
});

it('has a gradient to a second color, with the image at its place', () => {
  const colorAt = (element: ElementComponent, x: number, y: number) =>
    cut(element, 0)
      .inside.flat()
      .find((corner) => corner[0] === x && corner[1] === y)!
      .slice(2);
  const element = image({ color: [1, 0, 0, 1], gradient: 'vertical', gradientColor: [0, 0, 1, 0] });
  // The top of an image is where its second coordinate is 0.
  expect(colorAt(element, -10, 10)).toEqual([0, 0, 1, 0, 0, 1]);
  expect(colorAt(element, -10, -10)).toEqual([0, 1, 0, 0, 1, 0]);
  element.gradient = 'horizontal';
  expect(colorAt(element, -10, -10)).toEqual([0, 1, 1, 0, 0, 1]);
  expect(colorAt(element, 10, -10)).toEqual([1, 1, 0, 0, 1, 0]);
});

it('fades and darkens the border and the gradient with the color', () => {
  const element = image({
    color: [1, 1, 1, 0.5],
    borderWidth: 1,
    borderColor: [1, 1, 1, 1],
    gradient: 'vertical',
    gradientColor: [1, 1, 1, 0.8],
  });
  element.opacity = 0.25;
  const { end, border } = shapeOf(element)!.colors([1, 0.5, 1, 0.25]);
  expect(border).toEqual([1, 0.5, 1, 0.5]);
  expect(end).toEqual([1, 0.5, 1, 0.4]);
  // Brighter than it was made, it stays as it is.
  expect(shapeOf(element)!.colors([1, 1, 1, 1]).border).toEqual([1, 1, 1, 1]);
});

it('gives clones the same shape, but one of their own', () => {
  const element = image({ cornerRadius: [1, 2, 3, 4], borderWidth: 2 });
  const clone = element.entity.clone();
  screen.addChild(clone);
  expect(clone.element).toMatchObject({ cornerRadius: [1, 2, 3, 4], borderWidth: 2 });
  clone.element!.borderColor = new Color(1, 0, 0);
  expect(element.borderColor).toEqual(new Color(0, 0, 0, 1));
  const mesh = drawn(clone.element!).mesh!;
  expect(mesh).not.toBe(drawn(element).mesh);
  const destroy = vi.spyOn(mesh, 'destroy');
  clone.destroy();
  expect(destroy).toHaveBeenCalled();
});

it('cuts a mask with round corners, also one with an image, and shows no border of it', () => {
  const mask = image({ mask: true, cornerRadius: [5, 5, 5, 5], borderWidth: 2 });
  mask.texture = new Texture(app.graphicsDevice, { width: 8, height: 8, mipmaps: false });
  const plain = image({ mask: true });
  expect(drawn(mask).mesh).not.toBe(drawn(plain).mesh);
  // The material that marks where the mask is.
  expect(drawn(mask).material).toBe(drawn(plain).material);
  const { center, halfExtents } = drawn(mask).mesh!.aabb;
  expect([center.x, center.y, halfExtents.x, halfExtents.y]).toEqual([0, 0, 10, 10]);
});
