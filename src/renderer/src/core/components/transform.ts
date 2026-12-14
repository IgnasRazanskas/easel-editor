import { Component, type ComponentData } from '../component';
import { isVec3, vec3, type Vec3 } from '../math';

export interface TransformProps {
  [key: string]: unknown;
  position: Vec3;
  /** Euler angles in degrees. */
  rotation: Vec3;
  scale: Vec3;
}

export interface TransformData extends ComponentData, TransformProps {
  type: 'transform';
}

/** Local position, rotation and scale relative to the parent. Every GameObject has exactly one. */
export class TransformComponent extends Component<TransformProps> {
  static readonly type = 'transform';
  readonly type = TransformComponent.type;

  constructor(values: Partial<TransformProps> = {}) {
    super({
      position: values.position ?? vec3(),
      rotation: values.rotation ?? vec3(),
      scale: values.scale ?? vec3(1, 1, 1),
    });
  }

  get position(): Readonly<Vec3> {
    return this.getProperty('position');
  }
  get rotation(): Readonly<Vec3> {
    return this.getProperty('rotation');
  }
  get scale(): Readonly<Vec3> {
    return this.getProperty('scale');
  }

  setPosition(value: Readonly<Vec3>, source?: unknown): void {
    this.setProperties({ position: [...value] }, source);
  }

  setRotation(value: Readonly<Vec3>, source?: unknown): void {
    this.setProperties({ rotation: [...value] }, source);
  }

  setScale(value: Readonly<Vec3>, source?: unknown): void {
    this.setProperties({ scale: [...value] }, source);
  }

  /** Sets any of the three at once with a single change notification. */
  set(
    values: { position?: Readonly<Vec3>; rotation?: Readonly<Vec3>; scale?: Readonly<Vec3> },
    source?: unknown,
  ): void {
    this.setProperties(
      {
        ...(values.position ? { position: [...values.position] as Vec3 } : {}),
        ...(values.rotation ? { rotation: [...values.rotation] as Vec3 } : {}),
        ...(values.scale ? { scale: [...values.scale] as Vec3 } : {}),
      },
      source,
    );
  }

  override toJSON(): TransformData {
    return super.toJSON() as TransformData;
  }

  static fromJSON(data: ComponentData): TransformComponent {
    const values: Partial<TransformProps> = {};
    for (const key of ['position', 'rotation', 'scale'] as const) {
      const value = data[key];
      if (value === undefined) continue;
      if (!isVec3(value)) throw new TypeError(`transform.${key} must be an array of 3 numbers`);
      values[key] = value;
    }
    return new TransformComponent(values);
  }
}
