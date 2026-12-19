// @vitest-environment jsdom
import { Application, Entity, NullGraphicsDevice } from 'playcanvas';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { look, orbit, pan } from './camera-math';
import { EditorCamera } from './editor-camera';

const height = 480;
let canvas: HTMLCanvasElement;
let app: Application;
let entity: Entity;
let camera: EditorCamera;

beforeEach(() => {
  canvas = document.createElement('canvas');
  Object.defineProperty(canvas, 'clientHeight', { value: height });
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  entity = new Entity('Editor Camera', app);
  entity.addComponent('camera');
  camera = new EditorCamera(entity, canvas);
});

afterEach(() => {
  document.dispatchEvent(new PointerEvent('pointercancel'));
  camera.dispose();
  entity.destroy();
  app.destroy();
});

it('triples middle-drag panning while Shift is held', () => {
  const start = camera.view;
  const fov = camera.camera.fov;

  canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 1, shiftKey: true }));
  document.dispatchEvent(
    new PointerEvent('pointermove', { clientX: 12, clientY: 8, shiftKey: true }),
  );
  expect(camera.view).toEqual(pan(start, 36, 24, height, fov));

  const boosted = camera.view;
  document.dispatchEvent(new PointerEvent('pointermove', { clientX: 24, clientY: 16 }));
  expect(camera.view).toEqual(pan(boosted, 12, 8, height, fov));
});

it('orbits the framed center until flying, then looks in place during the same right drag', () => {
  camera.frame([4, 2, -3], 2);
  const framed = camera.view;
  canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 2 }));
  document.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: 10 }));
  expect(camera.view).toEqual(orbit(framed, -3, -3));

  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  camera.update(1 / 60);
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
  const flown = camera.view;
  expect(flown.pivot).not.toEqual(framed.pivot);

  document.dispatchEvent(new PointerEvent('pointermove', { clientX: 20, clientY: 20 }));
  expect(camera.view).toEqual(look(flown, -3, -3));
});

it('returns right drag to free look after panning a framed view', () => {
  camera.frame([4, 2, -3], 2);
  canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 1 }));
  document.dispatchEvent(new PointerEvent('pointermove', { clientX: 10 }));
  document.dispatchEvent(new PointerEvent('pointerup', { button: 1 }));
  const panned = camera.view;

  canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 2 }));
  document.dispatchEvent(new PointerEvent('pointermove', { clientX: 10 }));
  expect(camera.view).toEqual(look(panned, -3, 0));
});
