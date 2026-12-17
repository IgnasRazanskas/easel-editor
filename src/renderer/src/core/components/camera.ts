import { Component, omitEnabledWhenOn, readEnabled, type ComponentData } from '../component';

export interface CameraProps {
  [key: string]: unknown;
  /** Vertical field of view in degrees. */
  fov: number;
  near: number;
  far: number;
  /** False keeps the game from rendering through the camera. */
  enabled: boolean;
}

export interface CameraData extends ComponentData, CameraProps {
  type: 'camera';
}

export const DEFAULT_CAMERA: Readonly<CameraProps> = {
  fov: 60,
  near: 0.1,
  far: 1000,
  enabled: true,
};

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

  override toJSON(): CameraData {
    return omitEnabledWhenOn(super.toJSON() as CameraData);
  }

  static fromJSON(data: ComponentData): CameraComponent {
    const props: Partial<CameraProps> = { enabled: readEnabled(data) };
    for (const key of ['fov', 'near', 'far'] as const) {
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
    return new CameraComponent(props);
  }
}
