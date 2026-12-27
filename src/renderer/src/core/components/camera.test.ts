import { describe, expect, it } from 'vitest';
import { CameraComponent } from './camera';

describe('CameraComponent', () => {
  it('saves only the fields that differ from the defaults', () => {
    expect(new CameraComponent().toJSON()).toEqual({
      type: 'camera',
      fov: 60,
      near: 0.1,
      far: 1000,
    });
    const camera = new CameraComponent({ projection: 'orthographic', priority: 2 });
    expect(camera.toJSON()).toMatchObject({ projection: 'orthographic', priority: 2 });
    expect(camera.toJSON()).not.toHaveProperty('rect');
  });

  it('round-trips all settings', () => {
    const data = {
      type: 'camera',
      fov: 45,
      near: 1,
      far: 50,
      projection: 'orthographic',
      orthoHeight: 8,
      clearColor: [0, 0.5, 1, 1],
      clearColorBuffer: false,
      clearDepthBuffer: false,
      clearStencilBuffer: false,
      rect: [0.5, 0, 0.5, 0.5],
      priority: -3,
      frustumCulling: false,
      postProcessing: 'effects/Night.postprocessing.json',
    };
    expect(CameraComponent.fromJSON(data).toJSON()).toEqual(data);
  });

  it('rejects invalid settings', () => {
    const bad =
      (extra: object): (() => unknown) =>
      () =>
        CameraComponent.fromJSON({ type: 'camera', ...extra });
    expect(bad({ projection: 'fisheye' })).toThrow('projection');
    expect(bad({ orthoHeight: 0 })).toThrow('orthoHeight');
    expect(bad({ clearColor: [0, 0, 0] })).toThrow('clearColor');
    expect(bad({ clearColor: [0, 0, 0, 2] })).toThrow('clearColor');
    expect(bad({ rect: [0.5, 0, 0.6, 1] })).toThrow('rect');
    expect(bad({ priority: 1.5 })).toThrow('priority');
    expect(bad({ frustumCulling: 1 })).toThrow('frustumCulling');
    expect(bad({ postProcessing: {} })).toThrow('postProcessing');
  });
});
