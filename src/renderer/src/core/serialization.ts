import type { ComponentData } from './component';
import { getComponentDefinition } from './components/registry';
import { ScriptComponent } from './components/script';
import { TransformComponent } from './components/transform';
import { createId, GameObject } from './game-object';
import type { ScriptSchema } from './project-library';
import { Scene } from './scene';

export const SCENE_FORMAT = 'easel-scene';
export const SCENE_FORMAT_VERSION = 1;

export interface GameObjectData {
  id: string;
  name: string;
  /** Id of the parent, or null for root objects. Parents always come before their children. */
  parent: string | null;
  components: ComponentData[];
}

export interface SceneData {
  format: typeof SCENE_FORMAT;
  version: number;
  name: string;
  /** Attribute types of the scripts in the scene, for the game. The editor does not need them. */
  scripts?: Record<string, ScriptSchema>;
  objects: GameObjectData[];
}

export class SceneFormatError extends Error {
  override name = 'SceneFormatError';
}

export function serializeGameObject(object: GameObject): GameObjectData {
  return {
    id: object.id,
    name: object.name,
    parent: object.parent?.id ?? null,
    components: object.components.map((c) => c.toJSON()),
  };
}

/** A GameObject and its descendants, parents first. The root's parent is set to null. */
export function serializeSubtree(root: GameObject): GameObjectData[] {
  const out = [...root.walk()].map(serializeGameObject);
  if (out[0]) out[0].parent = null;
  return out;
}

export function serializeScene(
  scene: Scene,
  scripts: Record<string, ScriptSchema> = {},
): SceneData {
  return {
    format: SCENE_FORMAT,
    version: SCENE_FORMAT_VERSION,
    name: scene.name,
    ...(Object.keys(scripts).length > 0 ? { scripts } : {}),
    objects: [...scene.objects()].map(serializeGameObject),
  };
}

export function sceneToJSON(scene: Scene, scripts?: Record<string, ScriptSchema>): string {
  return `${JSON.stringify(serializeScene(scene, scripts), null, 2)}\n`;
}

/**
 * Builds GameObjects from serialized data, wiring up parents.
 * Returns the objects whose parent is null, in order.
 * @param options.newIds Give every object a fresh id (for duplicating).
 */
export function instantiate(data: unknown, options: { newIds?: boolean } = {}): GameObject[] {
  if (!Array.isArray(data)) throw new SceneFormatError('objects must be an array');
  const built = new Map<string, GameObject>();
  const roots: GameObject[] = [];

  data.forEach((raw: unknown, i) => {
    const where = `objects[${i}]`;
    if (!isRecord(raw)) throw new SceneFormatError(`${where} must be an object`);
    const { id, name, parent, components } = raw;
    if (typeof id !== 'string' || id === '') {
      throw new SceneFormatError(`${where}.id must be a string`);
    }
    if (built.has(id)) throw new SceneFormatError(`${where}.id "${id}" is used twice`);
    if (typeof name !== 'string') throw new SceneFormatError(`${where}.name must be a string`);
    if (parent !== null && typeof parent !== 'string') {
      throw new SceneFormatError(`${where}.parent must be a string or null`);
    }
    if (!Array.isArray(components)) {
      throw new SceneFormatError(`${where}.components must be an array`);
    }

    const componentData = components.map((c: unknown, j) => {
      if (!isRecord(c) || typeof c['type'] !== 'string') {
        throw new SceneFormatError(`${where}.components[${j}] must have a string type`);
      }
      return c as ComponentData;
    });

    const transformData = componentData.filter((c) => c.type === TransformComponent.type);
    if (transformData.length > 1) {
      throw new SceneFormatError(`${where} has more than one transform`);
    }
    let transform: TransformComponent | undefined;
    try {
      transform = transformData[0] ? TransformComponent.fromJSON(transformData[0]) : undefined;
    } catch (error) {
      throw new SceneFormatError(`${where}: ${(error as Error).message}`);
    }

    const object = new GameObject(name, {
      id: options.newIds ? createId() : id,
      ...(transform ? { transform } : {}),
    });

    for (const c of componentData) {
      if (c.type === TransformComponent.type) continue;
      const definition = getComponentDefinition(c.type);
      if (!definition) throw new SceneFormatError(`${where}: unknown component type "${c.type}"`);
      try {
        object.addComponent(definition.fromJSON(c));
      } catch (error) {
        throw new SceneFormatError(`${where}: ${(error as Error).message}`);
      }
    }

    const parentObject = parent === null ? undefined : built.get(parent);
    if (parent !== null && !parentObject) {
      throw new SceneFormatError(
        `${where}.parent "${parent}" was not found (parents must come before their children)`,
      );
    }
    if (parentObject) parentObject.attachChild(object, parentObject.children.length);
    else roots.push(object);
    built.set(id, object);
  });

  if (options.newIds) {
    const newIds = new Map([...built].map(([id, object]) => [id, object.id]));
    for (const object of built.values()) {
      for (const component of object.components) {
        if (component instanceof ScriptComponent) component.remapObjects(newIds);
      }
    }
  }
  return roots;
}

/** Parses and validates a scene file. Throws {@link SceneFormatError} on bad input. */
export function deserializeScene(input: unknown): Scene {
  let data = input;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch (error) {
      throw new SceneFormatError(`Not valid JSON: ${(error as Error).message}`);
    }
  }
  if (!isRecord(data)) throw new SceneFormatError('Scene file must contain a JSON object');
  if (data['format'] !== SCENE_FORMAT) {
    throw new SceneFormatError(`Not an Easel scene (format is not "${SCENE_FORMAT}")`);
  }
  const version = data['version'];
  if (typeof version !== 'number' || version > SCENE_FORMAT_VERSION || version < 1) {
    throw new SceneFormatError(`Unsupported scene version ${String(version)}`);
  }
  const name = typeof data['name'] === 'string' ? data['name'] : 'Untitled';

  const scene = new Scene(name);
  for (const root of instantiate(data['objects'])) scene.add(root);
  return scene;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
