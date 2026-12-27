import { Component, readEnabled, readLayers, type ComponentData } from '../component';
import { valuesEqual } from '../values';

export type CameraProjection = 'perspective' | 'orthographic';

export const CAMERA_PROJECTIONS: readonly CameraProjection[] = ['perspective', 'orthographic'];

export interface CameraProps {
  layers: string[];
  [key: string]: unknown;
  /** Vertical field of view in degrees. Used by the perspective projection. */
  fov: number;
  near: number;
  far: number;
  /** `perspective` or `orthographic`. */
  projection: CameraProjection;
  /** Half of the height the orthographic projection sees, in units. */
  orthoHeight: number;
  /** [r, g, b, a] from 0 to 1, the color the cleared part of the screen gets. */
  clearColor: number[];
  /** Whether the color of the screen is cleared before the camera draws. */
  clearColorBuffer: boolean;
  /** Whether the depth is cleared before the camera draws. */
  clearDepthBuffer: boolean;
  /** Whether the stencil is cleared before the camera draws. */
  clearStencilBuffer: boolean;
  /** [x, y, width, height] of the part of the window the camera draws in, from 0 to 1. */
  rect: number[];
  /** Cameras draw in order of priority, the lowest first. */
  priority: number;
  /** False draws objects even when they are outside of what the camera sees. */
  frustumCulling: boolean;
  /** The path of the post-processing profile with its effects, or null for none. */
  postProcessing: string | null;
  /** False keeps the game from rendering through the camera. */
  enabled: boolean;
}

export interface CameraData extends ComponentData, Partial<CameraProps> {
  type: 'camera';
}

export const DEFAULT_CAMERA: Readonly<CameraProps> = {
  layers: ['World'],
  fov: 60,
  near: 0.1,
  far: 1000,
  projection: 'perspective',
  orthoHeight: 5,
  clearColor: [0.75, 0.75, 0.75, 1],
  clearColorBuffer: true,
  clearDepthBuffer: true,
  clearStencilBuffer: true,
  rect: [0, 0, 1, 1],
  priority: 0,
  frustumCulling: true,
  postProcessing: null,
  enabled: true,
};

/** The fields that are left out of a saved camera while they have their default. */
const OPTIONAL_FIELDS = [
  'layers',
  'projection',
  'orthoHeight',
  'clearColor',
  'clearColorBuffer',
  'clearDepthBuffer',
  'clearStencilBuffer',
  'rect',
  'priority',
  'frustumCulling',
  'postProcessing',
  'enabled',
] as const;

const POSITIVE_NUMBERS = ['fov', 'near', 'far', 'orthoHeight'] as const;
const BOOLEANS = [
  'clearColorBuffer',
  'clearDepthBuffer',
  'clearStencilBuffer',
  'frustumCulling',
] as const;

/** A viewpoint the game renders from. The scene view only mirrors its settings. */
export class CameraComponent extends Component<CameraProps> {
  static readonly type = 'camera';
  readonly type = CameraComponent.type;

  constructor(props: Partial<CameraProps> = {}) {
    super({ ...DEFAULT_CAMERA, ...props });
  }

  get fov(): number {
    return this.getProperty('fov');
  }
  get near(): number {
    return this.getProperty('near');
  }
  get far(): number {
    return this.getProperty('far');
  }
  get projection(): CameraProjection {
    return this.getProperty('projection');
  }
  get orthoHeight(): number {
    return this.getProperty('orthoHeight');
  }
  get clearColor(): readonly number[] {
    return this.getProperty('clearColor');
  }
  get rect(): readonly number[] {
    return this.getProperty('rect');
  }
  get priority(): number {
    return this.getProperty('priority');
  }
  get postProcessing(): string | null {
    return this.getProperty('postProcessing');
  }

  override toJSON(): CameraData {
    const data = this.allProperties() as CameraData;
    for (const key of OPTIONAL_FIELDS) {
      if (valuesEqual(data[key], DEFAULT_CAMERA[key])) delete data[key];
    }
    return data;
  }

  static fromJSON(data: ComponentData): CameraComponent {
    const props: Partial<CameraProps> = { enabled: readEnabled(data), layers: readLayers(data) };
    for (const key of POSITIVE_NUMBERS) {
      const value = data[key];
      if (value === undefined) continue;
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
        throw new TypeError(`camera.${key} must be a positive number`);
      }
      props[key] = value;
    }
    if (props.fov !== undefined && props.fov >= 180) {
      throw new TypeError('camera.fov must be below 180');
    }
    const { projection, clearColor, rect, priority, postProcessing } = data;
    if (projection !== undefined) {
      if (projection !== 'perspective' && projection !== 'orthographic') {
        throw new TypeError('camera.projection must be "perspective" or "orthographic"');
      }
      props.projection = projection;
    }
    if (clearColor !== undefined) {
      if (!isNumberList(clearColor, 4) || clearColor.some((c) => c < 0 || c > 1)) {
        throw new TypeError('camera.clearColor must be [r, g, b, a] from 0 to 1');
      }
      props.clearColor = clearColor;
    }
    if (rect !== undefined) {
      if (!isNumberList(rect, 4)) throw new TypeError('camera.rect must be [x, y, width, height]');
      const [x, y, w, h] = rect as [number, number, number, number];
      const inside = x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1 && y + h <= 1;
      if (!inside) throw new TypeError('camera.rect must stay inside 0 to 1 and have a size');
      props.rect = rect;
    }
    if (priority !== undefined) {
      if (typeof priority !== 'number' || !Number.isInteger(priority)) {
        throw new TypeError('camera.priority must be an integer');
      }
      props.priority = priority;
    }
    if (postProcessing !== undefined) {
      if (postProcessing !== null && typeof postProcessing !== 'string') {
        throw new TypeError('camera.postProcessing must be a path or null');
      }
      props.postProcessing = postProcessing;
    }
    for (const key of BOOLEANS) {
      const value = data[key];
      if (value === undefined) continue;
      if (typeof value !== 'boolean') throw new TypeError(`camera.${key} must be a boolean`);
      props[key] = value;
    }
    return new CameraComponent(props);
  }
}

function isNumberList(value: unknown, length: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === length &&
    value.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}
