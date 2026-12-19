// @vitest-environment jsdom
import { Application, Entity, NullGraphicsDevice } from 'playcanvas';
import { expect, it } from 'vitest';
import { pan } from './camera-math';
import { EditorCamera } from './editor-camera';

it('triples middle-drag panning while Shift is held', () => {
  const canvas = document.createElement('canvas');
  const height = 480;
  Object.defineProperty(canvas, 'clientHeight', { value: height });
  const app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  const entity = new Entity('Editor Camera', app);
  entity.addComponent('camera');
  const camera = new EditorCamera(entity, canvas);
  const start = camera.view;
  const fov = camera.camera.fov;

  try {
    canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 1, shiftKey: true }));
    document.dispatchEvent(
      new PointerEvent('pointermove', { clientX: 12, clientY: 8, shiftKey: true }),
    );
    expect(camera.view).toEqual(pan(start, 36, 24, height, fov));

    const boosted = camera.view;
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 24, clientY: 16 }));
    expect(camera.view).toEqual(pan(boosted, 12, 8, height, fov));
  } finally {
    document.dispatchEvent(new PointerEvent('pointerup', { button: 1 }));
    camera.dispose();
    entity.destroy();
    app.destroy();
  }
});
