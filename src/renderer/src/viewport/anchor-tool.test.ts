// @vitest-environment jsdom
import { Application, Entity, NullGraphicsDevice, Ray, Vec3, type AppBase } from 'playcanvas';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Quad } from '../core/ui-anchors';
import { AnchorTool } from './anchor-tool';
import type { RectGizmoHost } from './rect-gizmo-tool';
import { SceneSync } from './scene-sync';
import { elementCorners } from './ui-bounds';

let app: AppBase;
let editor: Editor;
let sync: SceneSync;
let tool: AnchorTool;
let svg: SVGSVGElement;
let hud: GameObject;

beforeEach(() => {
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  const root = new Entity('Scene');
  app.root.addChild(root);
  editor = new Editor();
  svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  document.body.replaceChildren(canvas, svg);
  // Seen from the front, with one pixel for each unit of the Screen.
  const view = {
    near: 0,
    project: ([x, y]: [number, number, number]) => ({ x: x * 100, y: -y * 100, depth: 1 }),
    ray: (x: number, y: number) => new Ray(new Vec3(x / 100, -y / 100, 5), new Vec3(0, 0, -1)),
  };
  const host = { editor, canvas, view, source: 'view', snaps: () => false };
  sync = new SceneSync(root, host.source);
  sync.setScene(editor.scene);
  tool = new AnchorTool({ ...host, sync } as unknown as RectGizmoHost, svg);
  hud = editor.createUi('overlay-screen');
});

afterEach(() => {
  tool.dispose();
  sync.dispose();
  app.destroy();
});

const element = (object: GameObject) => object.getComponentByType('element')!;

/** The corners of an Element in the world, in units of the Screen. */
const corners = (object: GameObject): number[] =>
  elementCorners(sync.entityFor(object)!)!.flatMap(({ x, y }) => [x * 100, y * 100]);

function drag(target: Element, dx: number, dy: number): void {
  target.setPointerCapture = () => undefined;
  const send = (type: string, x: number, y: number): void => {
    target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));
  };
  send('pointerdown', 0, 0);
  send('pointermove', dx / 2, dy / 2);
  send('pointermove', dx, dy);
  send('pointerup', dx, dy);
}

const isShown = (part: SVGElement): boolean => part.style.display !== 'none';
const parts = (name: string) => [...svg.querySelectorAll<SVGElement>(name)];

function expectStays(object: GameObject, before: readonly number[]): void {
  corners(object).forEach((value, i) => expect(value).toBeCloseTo(before[i]!, 2));
}

it('moves the anchor by its dot and corner, and leaves a turned Element where it is', () => {
  const panel = editor.createUi('panel', { parent: hud });
  element(panel).setProperties({ width: 200, height: 120, pivot: [0.2, 0.9] });
  panel.transform.setPosition([-300, 80, 0]);
  panel.transform.setRotation([0, 0, 30]);
  panel.transform.setScale([1.5, 0.5, 1]);
  const label = editor.createUi('text', { parent: panel });
  const [before, labelBefore] = [corners(panel), corners(label)];
  tool.attach(panel);
  tool.update(sync.entityFor(panel)!);
  expect(parts('path').filter(isShown)).toHaveLength(4);
  const [dot, ...others] = parts('circle').filter(isShown);
  expect(others).toEqual([]);

  // To the top left corner of the window of 1280 by 720, almost.
  drag(dot!, -637, -357);
  expect(element(panel).getProperty('anchor')).toEqual([0, 1, 0, 1]);
  expect(panel.transform.position).toEqual([340, -280, 0]);
  expectStays(panel, before);

  // The arrow at the bottom right, so that both axes stretch.
  tool.update(sync.entityFor(panel)!);
  const arrow = parts('path').find(({ style }) => style.transform.includes('0.78'))!;
  drag(arrow, 640, 360);
  expect(element(panel).getProperty('anchor')).toEqual([0, 0.5, 0.5, 1]);
  expectStays(panel, before);
  expectStays(label, labelBefore);

  // The scene that is saved looks the same as what the drag left.
  sync.setScene(editor.scene);
  expectStays(panel, before);

  editor.history.undo();
  expect(element(panel).getProperty('anchor')).toEqual([0, 1, 0, 1]);
  expectStays(panel, before);
  editor.history.undo();
  expect(element(panel).getProperty('anchor')).toEqual([0.5, 0.5, 0.5, 0.5]);
  expect(panel.transform.position).toEqual([-300, 80, 0]);
  expectStays(panel, before);
});

it('goes back from a stretched Element in another one to a size', () => {
  const panel = editor.createUi('panel', { parent: hud });
  element(panel).setProperties({ width: 400, height: 200 });
  const bar = editor.createUi('image', { parent: panel });
  element(bar).setProperties({ anchor: [0, 1, 1, 1], margin: [20, 0, 60, 0], height: 30 });
  bar.transform.setPosition([0, -25, 0]);
  const before = corners(bar);
  tool.attach(bar);
  tool.update(sync.entityFor(bar)!);
  const dots = parts('circle').filter(isShown);
  expect(dots).toHaveLength(2);
  // The dot of the right side, all the way to the left one.
  drag(dots[0]!, -400, 0);
  const { anchor, width, margin } = element(bar).allProperties() as Record<string, Quad>;
  expect([anchor, width, margin]).toEqual([[0, 1, 0, 1], 320, [0, 0, 0, 0]]);
  expect(bar.transform.position).toEqual([180, -25, 0]);
  expectStays(bar, before);
});

it('is hidden in a Layout Group, which places the Element itself', () => {
  const row = editor.createUi('layout-group', { parent: hud });
  const image = editor.createUi('image', { parent: row });
  tool.attach(image);
  tool.update(sync.entityFor(image)!);
  expect(isShown(svg.querySelector('g')!)).toBe(false);
  expect(sync.placeOf(image)).toBeNull();
});
