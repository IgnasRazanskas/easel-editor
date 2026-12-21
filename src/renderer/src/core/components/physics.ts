import {
  characterSettings,
  colliderSettings,
  jointSettings,
  rigidbodySettings,
} from '../../../../main/projects/template/src/easel/physics-settings.js';
import { Component, omitDefaults, readEnabled, type ComponentData } from '../component';

const colliderDefaults = { ...colliderSettings(), enabled: true };
const rigidbodyDefaults = { ...rigidbodySettings(), enabled: true };
const jointDefaults = { ...jointSettings(), enabled: true };
const characterDefaults = { ...characterSettings(), enabled: true };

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

export class JointComponent extends Component<typeof jointDefaults> {
  static readonly type = 'joint';
  readonly type = JointComponent.type;

  constructor(props: Partial<typeof jointDefaults> = {}) {
    super({ ...jointDefaults, ...props });
  }

  override toJSON(): ComponentData {
    return omitDefaults(this.allProperties(), jointDefaults);
  }

  static fromJSON(data: ComponentData): JointComponent {
    return new JointComponent({ ...jointSettings(data), enabled: readEnabled(data) });
  }
}

export class CharacterControllerComponent extends Component<typeof characterDefaults> {
  static readonly type = 'character-controller';
  readonly type = CharacterControllerComponent.type;

  constructor(props: Partial<typeof characterDefaults> = {}) {
    super({ ...characterDefaults, ...props });
  }

  override toJSON(): ComponentData {
    return omitDefaults(this.allProperties(), characterDefaults);
  }

  static fromJSON(data: ComponentData): CharacterControllerComponent {
    return new CharacterControllerComponent({
      ...characterSettings(data),
      enabled: readEnabled(data),
    });
  }
}
