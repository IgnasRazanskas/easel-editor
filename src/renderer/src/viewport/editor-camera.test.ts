// @vitest-environment jsdom
import {
  Application,
  Entity,
  NullGraphicsDevice,
  PROJECTION_ORTHOGRAPHIC,
  PROJECTION_PERSPECTIVE,
  Vec3,
} from 'playcanvas';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { look, orbit, pan, unitsPerPixel } from './camera-math';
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
  app.root.addChild(entity);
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
  const rate = (6 * 1.2) / 1000; // the fly speed at distance 12, over 1000 pixels

  canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 1, shiftKey: true }));
  document.dispatchEvent(
    new PointerEvent('pointermove', { clientX: 12, clientY: 8, shiftKey: true }),
  );
  expect(camera.view).toEqual(pan(start, 12, 8, 3 * rate));

  const boosted = camera.view;
  document.dispatchEvent(new PointerEvent('pointermove', { clientX: 24, clientY: 16 }));
  expect(camera.view).toEqual(pan(boosted, 12, 8, rate));
});

it.each([
  ['the fly speed', 10, 1, 0.006],
  ['the wheel speed', 10, 0.5, 0.003],
  ['the distance', 100, 1, 0.06],
  ['the cursor when close', 1, 1, unitsPerPixel(1, height, 45)],
])('pans by %s', (_, distance, speed, rate) => {
  camera.show({ pivot: [0, 0, 0], yaw: 0, pitch: 0, distance });
  camera.speed = speed;
  canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 1 }));
  document.dispatchEvent(new PointerEvent('pointermove', { clientX: 100 }));
  expect(camera.pivot[0]).toBeCloseTo(-100 * rate);
});

it('orbits the framed center until flying, then looks in place during the same right drag', () => {
  camera.frame([4, 2, -3], 2);
  const frameDistance = camera.distance;
  canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }));
  expect(camera.distance).toBeCloseTo(frameDistance / 1.15);
  expect(camera.pivot).toEqual([4, 2, -3]);

  const framed = camera.view;
  canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 2 }));
  document.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: 10 }));
  expect(camera.view).toEqual(orbit(framed, -3, -3));

  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  camera.update(1 / 60);
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
  const flown = camera.view;
  expect(flown.pivot).not.toEqual(framed.pivot);

  canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }));
  expect(camera.view).toEqual(flown);
  document.dispatchEvent(new PointerEvent('pointermove', { clientX: 20, clientY: 20 }));
  expect(camera.view).toEqual(look(flown, -3, -3));
});

it('turns by the look sensitivity when looking around and orbiting', () => {
  camera.lookSensitivity = 2;
  const start = camera.view;
  canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 2 }));
  document.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: 5 }));
  expect(camera.view).toEqual(look(start, -6, -3));
  document.dispatchEvent(new PointerEvent('pointerup', { button: 2 }));

  const looked = camera.view;
  camera.orbitBy(10, 0);
  expect(camera.view).toEqual(orbit(looked, -6, 0));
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

it.each([
  [-100, 1.15],
  [100, 1 / 1.15],
  [-10_000, 10],
  [10_000, 0.1],
])('adjusts fly speed without zooming for a wheel delta of %s', (deltaY, multiplier) => {
  camera.show({ pivot: [0, 0, 0], yaw: 0, pitch: 0, distance: 10 });
  const start = camera.view;
  canvas.dispatchEvent(new WheelEvent('wheel', { deltaY }));
  expect(camera.view).toEqual(start);

  canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 2 }));
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  camera.update(0.5);
  expect(camera.pivot[2]).toBeCloseTo(-3 * multiplier);
});

it('zooms in and out with W and S in Iso without moving the camera or clip planes', () => {
  camera.setOrthographic(true);
  const start = camera.view;
  const position = entity.getPosition().clone();
  const { nearClip, farClip, orthoHeight } = camera.camera;
  canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }));
  expect(camera.camera.orthoHeight).toBe(orthoHeight);
  canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 2 }));

  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  camera.update(0.5);
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
  expect(camera.camera.orthoHeight).toBeCloseTo(orthoHeight / Math.pow(1.15, 4 * 1.15));
  expect(camera.pivot).toEqual(start.pivot);
  expect(entity.getPosition()).toEqual(position);
  expect(camera.camera.nearClip).toBe(nearClip);
  expect(camera.camera.farClip).toBe(farClip);

  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS' }));
  camera.update(0.5);
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS' }));
  expect(camera.camera.orthoHeight).toBeCloseTo(orthoHeight);
  expect(entity.getPosition()).toEqual(position);
});

it.each([
  ['from above', -25, 0],
  ['at a low angle', -5, 0],
  ['from below', 25, 0],
  ['with the pivot under the ground', -25, -30],
])('keeps the ground in front of a zoomed out Iso camera %s', (_, pitch, pivotY) => {
  camera.show({ pivot: [0, pivotY, 0], yaw: 0, pitch, distance: 12 });
  camera.setOrthographic(true);
  canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 2 }));
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS' }));
  camera.update(5);

  // The edge of the screen nearest the ground: the bottom from above, the top from below.
  const side = pitch < 0 ? -1 : 1;
  const edge = entity.up.clone().mulScalar(side * camera.camera.orthoHeight);
  edge.add(entity.getPosition());
  const depthToGround = -edge.y / entity.forward.y;
  expect(depthToGround).toBeGreaterThan(camera.camera.nearClip);
  expect(depthToGround).toBeLessThan(camera.camera.farClip);
});

it.each([false, true])(
  'matches projected size when switching either way (framed: %s)',
  (framed) => {
    camera.show({ pivot: [0, 0, 0], yaw: 0, pitch: 0, distance: 12 });
    if (framed) camera.frame([0, 0, 0], 5);
    const eyeZ = entity.getPosition().z;
    const screenX = (point: Vec3): number => {
      app.fire('prerender'); // Refresh the engine's cached view matrix after moving the camera.
      return camera.camera.worldToScreen(point, undefined, 640, 480).x;
    };
    const meshEdge = new Vec3(0.5, 0, 8);
    const perspectiveX = screenX(meshEdge);

    camera.setOrthographic(true, eyeZ - meshEdge.z);
    expect(screenX(meshEdge)).toBeCloseTo(perspectiveX);
    expect(entity.getPosition().z).toBeCloseTo(eyeZ);

    canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 2 }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    camera.update(0.125);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
    const otherMeshEdge = new Vec3(0.5, 0, 6);
    const isoX = screenX(otherMeshEdge);
    expect(isoX).toBeGreaterThan(perspectiveX);

    camera.setOrthographic(false, eyeZ - otherMeshEdge.z);
    expect(entity.getPosition().z).toBeCloseTo(otherMeshEdge.z + camera.distance);
    expect(screenX(otherMeshEdge)).toBeCloseTo(isoX);
  },
);

it('moves a flat view along with the mouse, and leaves the 3D view as it was', () => {
  const before = camera.view;
  const flat = { pivot: [0, 0, 0] as [number, number, number], yaw: 0, pitch: 0, distance: 10 };
  camera.showFlat(flat);
  const pixel = unitsPerPixel(10, height, 45);
  canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 2 }));
  document.dispatchEvent(new PointerEvent('pointermove', { clientX: 30, clientY: 10 }));
  document.dispatchEvent(new PointerEvent('pointerup', { button: 2 }));
  expect(camera.flatView).toEqual(pan(flat, 30, 10, pixel));

  canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }));
  expect(camera.flatView!.distance).toBeCloseTo(10 / 1.15);
  expect(camera.speed).toBe(1);
  expect(camera.view).toEqual(before);
  expect(entity.camera!.projection).toBe(PROJECTION_ORTHOGRAPHIC);

  // What shows another 3D view meanwhile, such as another scene, is there afterwards.
  const next = { ...before, distance: 40 };
  camera.show(next);
  expect(camera.flatView!.distance).toBeCloseTo(10 / 1.15);
  camera.showFlat(null);
  expect([camera.view, camera.flatView]).toEqual([next, null]);
  expect(entity.camera!.projection).toBe(PROJECTION_PERSPECTIVE);
});
