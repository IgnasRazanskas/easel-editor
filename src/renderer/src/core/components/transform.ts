import { Component, type ComponentData } from '../component';
import { isVec3, vec3, vec3Equals, type Vec3 } from '../math';

export interface TransformData extends ComponentData {
  type: 'transform';
  position: Vec3;
  /** Euler angles in degrees. */
  rotation: Vec3;
  scale: Vec3;
}

/** Local position, rotation and scale relative to the parent. Every GameObject has exactly one. */
export class TransformComponent extends Component {
  static readonly type = 'transform';
  readonly type = TransformComponent.type;

  private _position: Vec3 = vec3();
  private _rotation: Vec3 = vec3();
  private _scale: Vec3 = vec3(1, 1, 1);

  get position(): Readonly<Vec3> {
    return this._position;
  }
  get rotation(): Readonly<Vec3> {
    return this._rotation;
  }
  get scale(): Readonly<Vec3> {
    return this._scale;
  }

  setPosition(value: Readonly<Vec3>, source?: unknown): void {
    if (vec3Equals(this._position, value)) return;
    this._position = [...value];
    this.changed(source);
  }

  setRotation(value: Readonly<Vec3>, source?: unknown): void {
    if (vec3Equals(this._rotation, value)) return;
    this._rotation = [...value];
    this.changed(source);
  }

  setScale(value: Readonly<Vec3>, source?: unknown): void {
    if (vec3Equals(this._scale, value)) return;
    this._scale = [...value];
    this.changed(source);
  }

  /** Sets all three at once with a single change notification. */
  set(
    values: { position?: Readonly<Vec3>; rotation?: Readonly<Vec3>; scale?: Readonly<Vec3> },
    source?: unknown,
  ): void {
    let dirty = false;
    if (values.position && !vec3Equals(this._position, values.position)) {
      this._position = [...values.position];
      dirty = true;
    }
    if (values.rotation && !vec3Equals(this._rotation, values.rotation)) {
      this._rotation = [...values.rotation];
      dirty = true;
    }
    if (values.scale && !vec3Equals(this._scale, values.scale)) {
      this._scale = [...values.scale];
      dirty = true;
    }
    if (dirty) this.changed(source);
  }

  toJSON(): TransformData {
    return {
      type: 'transform',
      position: [...this._position],
      rotation: [...this._rotation],
      scale: [...this._scale],
    };
  }

  static fromJSON(data: ComponentData): TransformComponent {
    const t = new TransformComponent();
    for (const key of ['position', 'rotation', 'scale'] as const) {
      const value = data[key];
      if (value === undefined) continue;
      if (!isVec3(value)) throw new TypeError(`transform.${key} must be an array of 3 numbers`);
    }
    if (isVec3(data['position'])) t._position = [...data['position']];
    if (isVec3(data['rotation'])) t._rotation = [...data['rotation']];
    if (isVec3(data['scale'])) t._scale = [...data['scale']];
    return t;
  }
}
