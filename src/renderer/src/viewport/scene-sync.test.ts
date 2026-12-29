// @vitest-environment jsdom
import { Application, Entity, NullGraphicsDevice, type AppBase } from 'playcanvas';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { SceneSync } from './scene-sync';

let app: AppBase;
let editor: Editor;
let sync: SceneSync;

beforeEach(() => {
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  editor = new Editor();
  const root = new Entity('Scene');
  app.root.addChild(root);
  sync = new SceneSync(root, null);
  sync.setScene(editor.scene);
});

afterEach(() => {
  sync.dispose();
  app.destroy();
});

const place = (object: GameObject): number[] => {
  const { x, y, z } = sync.entityFor(object)!.getPosition();
  return [x, y, z].map((n) => Math.round(n * 1000) / 1000 || 0);
};

it('stacks the overlays in the middle of the world, equally high, and puts them back', () => {
  const group = editor.createEmpty();
  group.transform.setPosition([9, 0, 0]);
  group.transform.setScale([2, 2, 2]);
  const hud = editor.createUi('overlay-screen', { parent: group });
  hud.transform.setPosition([1, 2, 3]);
  hud.transform.setRotation([0, 90, 0]);
  hud.getComponentByType('screen')!.setProperties({ resolution: [800, 360] });
  const corner = editor.createUi('image', { parent: hud });
  corner.getComponentByType('element')!.setProperties({ anchor: [1, 1, 1, 1] });
  const sign = editor.createUi('screen', { parent: group });
  const [hudPlace, signPlace] = [place(hud), place(sign)];

  sync.stackOverlays(true);
  expect(place(hud)).toEqual([0, 0, 0]);
  expect(place(corner)).toEqual([8, 3.6, 0]);
  expect(place(sign)).toEqual(signPlace);
  // An overlay that becomes a sign goes back to where that stands.
  hud.getComponentByType('screen')!.setProperties({ space: 'world' });
  sync.stackOverlays(true);
  expect(place(hud)).toEqual(hudPlace);

  editor.history.undo();
  sync.stackOverlays(false);
  expect(place(hud)).toEqual(hudPlace);
  expect(hud.transform.position).toEqual([1, 2, 3]);
});

it('fades UI around a prefab', () => {
  sync.uiOpacity = 0.5;
  const image = editor.createUi('image');
  image.getComponentByType('element')!.setProperties({ color: [1, 1, 1, 0.8] });
  const { element } = sync.entityFor(image)!;
  expect(element!.opacity).toBeCloseTo(0.4);
});

it('arranges UI without a Screen in one of the given size', () => {
  const hud = editor.createUi('overlay-screen');
  const button = editor.createUi('button', { parent: hud });
  expect(sync.sizeAround(button)).toEqual({ width: 1280, height: 720 });
  const { width, height } = button.getComponentByType('element')!.allProperties();
  expect(sync.sizeAround(button.children[0]!)).toEqual({ width, height });
  expect(sync.sizeAround(hud)).toBeNull();

  button.getComponentByType('element')!.setProperties({ anchor: [1, 0, 1, 0] });
  button.transform.setPosition([-100, 50, 0]);
  editor.openPrefab(editor.prefabs.create(button, 'prefabs'));
  const { root } = editor.focus!;
  root.transform.setPosition([-100, 50, 0]);
  sync.setScene(editor.scene, false, { width: 400, height: 200 });
  expect(place(root)).toEqual([100, -50, 0]);
  // The label fills the button, so it is in the middle of it.
  expect(place(root.children[0]!)).toEqual([100, -50, 0]);
});
