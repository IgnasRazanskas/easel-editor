import type { Component, ComponentData } from '../component';
import { CameraComponent } from './camera';
import { MeshRendererComponent } from './mesh-renderer';
import { TransformComponent } from './transform';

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
];

const byType = new Map(definitions.map((d) => [d.type, d]));

export function getComponentDefinition(type: string): ComponentDefinition | undefined {
  return byType.get(type);
}

export function listComponentDefinitions(): readonly ComponentDefinition[] {
  return definitions;
}
