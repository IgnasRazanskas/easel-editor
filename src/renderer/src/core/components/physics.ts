import {
  colliderSettings,
  rigidbodySettings,
} from '../../../../main/projects/template/src/easel/physics-settings.js';
import { Component, omitDefaults, readEnabled, type ComponentData } from '../component';

const colliderDefaults = { ...colliderSettings(), enabled: true };
const rigidbodyDefaults = { ...rigidbodySettings(), enabled: true };

export class ColliderComponent extends Component<typeof colliderDefaults> {
  static readonly type = 'collider';
  readonly type = ColliderComponent.type;

  constructor(props: Partial<typeof colliderDefaults> = {}) {
    super({ ...colliderDefaults, ...props });
  }

  override toJSON(): ComponentData {
    return omitDefaults(this.allProperties(), colliderDefaults);
  }

  static fromJSON(data: ComponentData): ColliderComponent {
    return new ColliderComponent({ ...colliderSettings(data), enabled: readEnabled(data) });
  }
}

export class RigidbodyComponent extends Component<typeof rigidbodyDefaults> {
  static readonly type = 'rigidbody';
  readonly type = RigidbodyComponent.type;

  constructor(props: Partial<typeof rigidbodyDefaults> = {}) {
    super({ ...rigidbodyDefaults, ...props });
  }

  override toJSON(): ComponentData {
    return omitDefaults(this.allProperties(), rigidbodyDefaults);
  }

  static fromJSON(data: ComponentData): RigidbodyComponent {
    return new RigidbodyComponent({ ...rigidbodySettings(data), enabled: readEnabled(data) });
  }
}
