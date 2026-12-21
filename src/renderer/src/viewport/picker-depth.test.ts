// @vitest-environment jsdom
import {
  Application,
  Entity,
  NullGraphicsDevice,
  PROJECTION_ORTHOGRAPHIC,
  PROJECTION_PERSPECTIVE,
  type AppBase,
} from 'playcanvas';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { unpackDepth, unprojectDepth } from './picker-depth';

function packDepth(depth: number): [number, number, number, number] {
  const bits = new Uint32Array(new Float32Array([depth]).buffer)[0]!;
  return [bits >>> 24, (bits >>> 16) & 0xff, (bits >>> 8) & 0xff, bits & 0xff];
}

describe('unpackDepth', () => {
  it('reads the float that the picker packs in the bytes of a pixel', () => {
    expect(unpackDepth(...packDepth(0.25))).toBe(0.25);
    expect(unpackDepth(...packDepth(0))).toBe(0);
  });

  it('is null where nothing was drawn', () => {
    expect(unpackDepth(255, 255, 255, 255)).toBeNull();
  });
});

describe('unprojectDepth', () => {
  let app: AppBase;

  beforeEach(() => {
    const canvas = document.createElement('canvas');
    app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  });

  afterEach(() => app.destroy());

  it('finds the point at a linear depth between the clip planes', () => {
    for (const projection of [PROJECTION_PERSPECTIVE, PROJECTION_ORTHOGRAPHIC]) {
      const entity = new Entity();
      entity.addComponent('camera', { nearClip: 1, farClip: 101, projection, aspectRatio: 1 });
      entity.setPosition(0, 0, 10);
      app.root.addChild(entity);
      const [x, y, z] = unprojectDepth(entity.camera!, 0.5, 0.5, 0.25);
      expect(x).toBeCloseTo(0);
      expect(y).toBeCloseTo(0);
      // A quarter of the way from the near plane (z = 9) to the far plane (z = -91).
      expect(z).toBeCloseTo(-16);
      entity.destroy();
    }
  });
});
