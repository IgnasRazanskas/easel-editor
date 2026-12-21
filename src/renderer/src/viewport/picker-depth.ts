import {
  Mat4,
  PROJECTION_ORTHOGRAPHIC,
  Vec4,
  WebglGraphicsDevice,
  type CameraComponent,
  type GraphicsDevice,
  type Picker,
  type RenderTarget,
} from 'playcanvas';
import type { Vec3 } from '../core/math';

/** What `Picker.getWorldPointAsync` reads, which PlayCanvas keeps private. */
interface PickerDepth {
  device: GraphicsDevice;
  renderTargetDepth: RenderTarget | null;
}

const floatView = new Float32Array(1);
const bitsView = new Uint32Array(floatView.buffer);
const pixels = new Uint8Array(4);

/**
 * The linear depth from 0 (near) to 1 (far) that a depth picker packs into the bytes of one pixel
 * as the bits of a float, or null where nothing was drawn.
 */
export function unpackDepth(r: number, g: number, b: number, a: number): number | null {
  const bits = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
  if (bits === 0xffffffff) return null;
  bitsView[0] = bits;
  return floatView[0]!;
}

/**
 * The world point drawn at a pixel of a prepared depth picker, read right away like
 * `Picker.getSelection` does. `Picker.getWorldPointAsync` waits frames for the GPU, so a point
 * that follows the pointer would lag behind it.
 * @param x Device pixels from the left, as for the picker.
 * @param y Device pixels from the top.
 * @returns Null where nothing was drawn, or if the device cannot read pixels synchronously.
 */
export function pickWorldPoint(
  picker: Picker,
  camera: CameraComponent,
  x: number,
  y: number,
): Vec3 | null {
  const { device, renderTargetDepth: target } = picker as unknown as PickerDepth;
  if (!(device instanceof WebglGraphicsDevice) || !target) return null;
  const px = Math.min(Math.max(Math.floor(x), 0), target.width - 1);
  const py = Math.min(Math.max(Math.floor(y), 0), target.height - 1);
  device.setRenderTarget(target);
  device.updateBegin();
  // WebGL rows start at the bottom.
  device.readPixels(px, target.height - 1 - py, 1, 1, pixels);
  device.updateEnd();
  const depth = unpackDepth(pixels[0]!, pixels[1]!, pixels[2]!, pixels[3]!);
  if (depth === null) return null;
  return unprojectDepth(camera, (px + 0.5) / target.width, (py + 0.5) / target.height, depth);
}

/**
 * The world point at a place on the camera's image, as `Picker.getWorldPointAsync` computes it.
 * @param u From 0 at the left to 1 at the right.
 * @param v From 0 at the top to 1 at the bottom.
 * @param depth Linear depth from 0 at the near plane to 1 at the far plane.
 */
export function unprojectDepth(camera: CameraComponent, u: number, v: number, depth: number): Vec3 {
  const { nearClip: near, farClip: far } = camera;
  const isOrtho = camera.projection === PROJECTION_ORTHOGRAPHIC;
  const ndcDepth = isOrtho ? depth : (far * depth) / (depth * (far - near) + near);
  const { projectionMatrix, viewMatrix } = camera.camera;
  const inverse = new Mat4().mul2(projectionMatrix, viewMatrix).invert();
  const point = new Vec4(u * 2 - 1, (1 - v) * 2 - 1, ndcDepth * 2 - 1, 1);
  inverse.transformVec4(point, point);
  return [point.x / point.w, point.y / point.w, point.z / point.w];
}
