import { packageOfType } from '../../../../shared/component-types';
import type { Component, ComponentData } from '../component';
import { labelFromName } from '../naming';
import { AnimComponent } from './anim';
import { CameraComponent } from './camera';
import { GSplatComponent } from './gsplat';
import { LightComponent } from './light';
import { MeshRendererComponent } from './mesh-renderer';
import { NetworkObjectComponent } from './network';
import { findPackageType, listPackageTypes, PackageComponent } from './package';
import { ParticleSystemComponent } from './particle-system';
import {
  CharacterControllerComponent,
  ColliderComponent,
  JointComponent,
  RigidbodyComponent,
} from './physics';
import { ScriptComponent, scriptNameFromType } from './script';
import { AudioListenerComponent, SoundComponent } from './sound';
import { TransformComponent } from './transform';
import { SpriteComponent } from './sprite';
import { uiTypes, WorldUiComponent } from './world-ui';

export interface ComponentDefinition {
  type: string;
  displayName: string;
  /** False for components every GameObject must keep (Transform). */
  removable: boolean;
  /** Whether it appears in the inspector's "Add Component" list. */
  addable: boolean;
  create(): Component;
  fromJSON(data: ComponentData): Component;
}

const definitions: ComponentDefinition[] = [
  {
    type: TransformComponent.type,
    displayName: 'Transform',
    removable: false,
    addable: false,
    create: () => new TransformComponent(),
    fromJSON: (data) => TransformComponent.fromJSON(data),
  },
  {
    type: MeshRendererComponent.type,
    displayName: 'Mesh Renderer',
    removable: true,
    addable: true,
    create: () => new MeshRendererComponent(),
    fromJSON: (data) => MeshRendererComponent.fromJSON(data),
  },
  {
    type: CameraComponent.type,
    displayName: 'Camera',
    removable: true,
    addable: true,
    create: () => new CameraComponent(),
    fromJSON: (data) => CameraComponent.fromJSON(data),
  },
  {
    type: LightComponent.type,
    displayName: 'Light',
    removable: true,
    addable: true,
    create: () => new LightComponent(),
    fromJSON: (data) => LightComponent.fromJSON(data),
  },
  {
    type: AnimComponent.type,
    displayName: 'Anim',
    removable: true,
    addable: true,
    create: () => new AnimComponent(),
    fromJSON: (data) => AnimComponent.fromJSON(data),
  },
  {
    type: ColliderComponent.type,
    displayName: 'Collider',
    removable: true,
    addable: true,
    create: () => new ColliderComponent(),
    fromJSON: (data) => ColliderComponent.fromJSON(data),
  },
  {
    type: RigidbodyComponent.type,
    displayName: 'Rigidbody',
    removable: true,
    addable: true,
    create: () => new RigidbodyComponent(),
    fromJSON: (data) => RigidbodyComponent.fromJSON(data),
  },
  {
    type: JointComponent.type,
    displayName: 'Joint',
    removable: true,
    addable: true,
    create: () => new JointComponent(),
    fromJSON: (data) => JointComponent.fromJSON(data),
  },
  {
    type: CharacterControllerComponent.type,
    displayName: 'Character Controller',
    removable: true,
    addable: true,
    create: () => new CharacterControllerComponent(),
    fromJSON: (data) => CharacterControllerComponent.fromJSON(data),
  },
  {
    type: NetworkObjectComponent.type,
    displayName: 'Network Object',
    removable: true,
    addable: true,
    create: () => new NetworkObjectComponent(),
    fromJSON: (data) => NetworkObjectComponent.fromJSON(data),
  },
  {
    type: ParticleSystemComponent.type,
    displayName: 'Particle System',
    removable: true,
    addable: true,
    create: () => new ParticleSystemComponent(),
    fromJSON: (data) => ParticleSystemComponent.fromJSON(data),
  },
  {
    type: SoundComponent.type,
    displayName: 'Sound',
    removable: true,
    addable: true,
    create: () => new SoundComponent(),
    fromJSON: (data) => SoundComponent.fromJSON(data),
  },
  {
    type: AudioListenerComponent.type,
    displayName: 'Audio Listener',
    removable: true,
    addable: true,
    create: () => new AudioListenerComponent(),
    fromJSON: (data) => AudioListenerComponent.fromJSON(data),
  },
  {
    type: SpriteComponent.type,
    displayName: 'Sprite',
    removable: true,
    addable: true,
    create: () => new SpriteComponent(),
    fromJSON: (data) => SpriteComponent.fromJSON(data),
  },
  ...uiTypes.map((type): ComponentDefinition => ({
    type,
    displayName: labelFromName(type),
    removable: true,
    addable: true,
    create: () => new WorldUiComponent(type),
    fromJSON: (data) => new WorldUiComponent(type, data),
  })),
  {
    type: GSplatComponent.type,
    displayName: 'GSplat',
    removable: true,
    addable: true,
    create: () => new GSplatComponent(),
    fromJSON: (data) => GSplatComponent.fromJSON(data),
  },
];

const byType = new Map(definitions.map((d) => [d.type, d]));

export function getComponentDefinition(type: string): ComponentDefinition | undefined {
  return byType.get(type) ?? scriptDefinition(type) ?? packageDefinition(type);
}

/** Any `script:…` type is valid, whether or not the project has that script right now. */
function scriptDefinition(type: string): ComponentDefinition | undefined {
  const name = scriptNameFromType(type);
  if (!name) return undefined;
  return {
    type,
    displayName: labelFromName(name),
    removable: true,
    addable: false,
    create: () => new ScriptComponent(name),
    fromJSON: (data) => ScriptComponent.fromJSON(data),
  };
}

/** Any type of a package is valid, whether or not the project has that package right now. */
function packageDefinition(type: string): ComponentDefinition | undefined {
  if (packageOfType(type) === null) return undefined;
  const known = findPackageType(type);
  return {
    type,
    displayName: known?.title ?? labelFromName(type.slice(type.indexOf(':') + 1)),
    removable: true,
    addable: known !== undefined,
    create: () => new PackageComponent(type),
    fromJSON: (data) => PackageComponent.fromJSON(data),
  };
}

/** A saved component with the properties that were left out because they have their default. */
export function withDefaults(data: ComponentData): ComponentData {
  try {
    return getComponentDefinition(data.type)?.fromJSON(data).allProperties() ?? data;
  } catch {
    return data; // not valid, which is reported when it is built
  }
}

/** The built-in components. Scripts of the project are listed by the project library. */
export function listComponentDefinitions(): readonly ComponentDefinition[] {
  return definitions;
}

/** The components of the packages of the project. */
export function listPackageDefinitions(): ComponentDefinition[] {
  return listPackageTypes().flatMap(({ type }) => packageDefinition(type) ?? []);
}
