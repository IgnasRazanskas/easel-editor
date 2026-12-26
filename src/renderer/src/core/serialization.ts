import {
  parseLookColor,
  parseSceneIcon,
  type LookColor,
  type SceneIcon,
} from '../../../shared/object-looks';
import type { ComponentData } from './component';
import { PackageComponent } from './components/package';
import { getComponentDefinition } from './components/registry';
import { TransformComponent } from './components/transform';
import { createId, GameObject } from './game-object';
import type { PrefabLinkData } from './prefabs/prefab';
import type { ScriptSchema } from './project-library';
import { Scene } from './scene';

export const SCENE_FORMAT = 'easel-scene';
export const SCENE_FORMAT_VERSION = 1;

export interface GameObjectData {
  id: string;
  name: string;
  /** Id of the parent, or null for root objects. Parents always come before their children. */
  parent: string | null;
  /** False if the object is switched off. Left out when it is on. */
  enabled?: boolean;
  /** Text labels to find the object by. Left out when there are none. */
  tags?: string[];
  /**
   * True if the object never moves, with everything inside. False leaves one out that is inside of a
   * static one. Left out if it is like the object that it is in.
   */
  static?: boolean;
  /** Marks the object in the scene view. Only for the editor. Left out when there is none. */
  sceneIcon?: SceneIcon;
  /** The color of its row in the Hierarchy. Only for the editor. Left out when there is none. */
  hierarchyColor?: LookColor;
  /**
   * Set on objects of a prefab instance. The object is saved completely all the same, so the game
   * can load it without the prefab.
   */
  prefab?: PrefabLinkData;
  components: ComponentData[];
}

export interface SceneData {
  settings?: Scene['settings'];
  format: typeof SCENE_FORMAT;
  version: number;
  name: string;
  /** Attribute types of the scripts in the scene, for the game. The editor does not need them. */
  scripts?: Record<string, ScriptSchema>;
  objects: GameObjectData[];
}

/** Prefab links in their saved form, which lists overrides. See `describeLinks`. */
type Links = ReadonlyMap<GameObject, PrefabLinkData>;

export class SceneFormatError extends Error {
  override name = 'SceneFormatError';
}

export function serializeGameObject(object: GameObject, links?: Links): GameObjectData {
  const prefab = links?.get(object) ?? plainLink(object);
  return {
    id: object.id,
    name: object.name,
    parent: object.parent?.id ?? null,
    ...(object.enabled ? {} : { enabled: false }),
    ...(object.tags.length > 0 ? { tags: [...object.tags] } : {}),
    ...(object.static === null ? {} : { static: object.static }),
    ...(object.sceneIcon ? { sceneIcon: { ...object.sceneIcon } } : {}),
    ...(object.hierarchyColor ? { hierarchyColor: object.hierarchyColor } : {}),
    ...(prefab ? { prefab } : {}),
    components: object.components.map((c) => c.toJSON()),
  };
}

function plainLink({ prefabLink }: GameObject): PrefabLinkData | null {
  return prefabLink && { id: prefabLink.prefab, object: prefabLink.object };
}

/** A GameObject and its descendants, parents first. The root's parent is set to null. */
export function serializeSubtree(root: GameObject, links?: Links): GameObjectData[] {
  const out = [...root.walk()].map((object) => serializeGameObject(object, links));
  if (out[0]) out[0].parent = null;
  return out;
}

export function serializeScene(
  scene: Scene,
  scripts: Record<string, ScriptSchema> = {},
  links?: Links,
): SceneData {
  return {
    format: SCENE_FORMAT,
    version: SCENE_FORMAT_VERSION,
    name: scene.name,
    settings: scene.settings,
    ...(Object.keys(scripts).length > 0 ? { scripts } : {}),
    objects: [...scene.objects()].map((object) => serializeGameObject(object, links)),
  };
}

export function sceneToJSON(
  scene: Scene,
  scripts?: Record<string, ScriptSchema>,
  links?: Links,
): string {
  return `${JSON.stringify(serializeScene(scene, scripts, links), null, 2)}\n`;
}

/**
 * Builds GameObjects from serialized data, wiring up parents.
 * Returns the objects whose parent is null, in order.
 * @param options.newIds Give every object a fresh id (for duplicating).
 * @param options.links Receives the prefab links of the objects as they were saved.
 */
export function instantiate(
  data: unknown,
  options: { newIds?: boolean; links?: Map<GameObject, PrefabLinkData> } = {},
): GameObject[] {
  if (!Array.isArray(data)) throw new SceneFormatError('objects must be an array');
  const built = new Map<string, GameObject>();
  const roots: GameObject[] = [];

  data.forEach((raw: unknown, i) => {
    const where = `objects[${i}]`;
    if (!isRecord(raw)) throw new SceneFormatError(`${where} must be an object`);
    const { id, name, parent, enabled = true, tags = [], prefab, components } = raw;
    const { static: isStatic = null } = raw;
    if (typeof id !== 'string' || id === '') {
      throw new SceneFormatError(`${where}.id must be a string`);
    }
    if (built.has(id)) throw new SceneFormatError(`${where}.id "${id}" is used twice`);
    if (typeof name !== 'string') throw new SceneFormatError(`${where}.name must be a string`);
    if (parent !== null && typeof parent !== 'string') {
      throw new SceneFormatError(`${where}.parent must be a string or null`);
    }
    if (typeof enabled !== 'boolean') {
      throw new SceneFormatError(`${where}.enabled must be true or false`);
    }
    if (!Array.isArray(tags) || !tags.every((tag) => typeof tag === 'string')) {
      throw new SceneFormatError(`${where}.tags must be a list of strings`);
    }
    if (isStatic !== null && typeof isStatic !== 'boolean') {
      throw new SceneFormatError(`${where}.static must be true or false`);
    }
    if (prefab !== undefined && !isPrefabLink(prefab)) {
      throw new SceneFormatError(`${where}.prefab must have an id and an object`);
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
      enabled,
      tags,
      static: isStatic,
      sceneIcon: parseSceneIcon(raw['sceneIcon']),
      hierarchyColor: parseLookColor(raw['hierarchyColor']),
      ...(transform ? { transform } : {}),
      ...(prefab ? { prefabLink: { prefab: prefab.id, object: prefab.object } } : {}),
    });
    if (prefab) options.links?.set(object, prefab);

    for (const c of componentData) {
      if (c.type === TransformComponent.type) continue;
      const definition = getComponentDefinition(c.type);
      if (!definition) throw new SceneFormatError(`${where}: unknown component type "${c.type}"`);
      try {
        const component = object.addComponent(definition.fromJSON(c));
        if (component instanceof PackageComponent && component.problem !== null) {
          component.setSavedOverrides(overriddenFields(prefab?.overrides, c.type));
        }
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
      for (const component of object.components) component.remapReferences(newIds);
    }
  }
  return roots;
}

/**
 * Parses and validates a scene file. Throws {@link SceneFormatError} on bad input.
 * @param links Receives the prefab links of the objects as they were saved.
 */
export function deserializeScene(input: unknown, links?: Map<GameObject, PrefabLinkData>): Scene {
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

  const scene = new Scene(name, data['settings']);
  for (const root of instantiate(data['objects'], { links })) scene.add(root);
  return scene;
}

/** The fields of a component that an instance of a prefab changed. Null if nothing says so. */
function overriddenFields(overrides: readonly string[] | undefined, type: string): string[] | null {
  const start = `${type}.`;
  const keys = overrides?.filter((key) => key.startsWith(start));
  return keys?.map((key) => key.slice(start.length)) ?? null;
}

function isPrefabLink(value: unknown): value is PrefabLinkData {
  if (!isRecord(value)) return false;
  const { id, object, overrides = [], removed = [] } = value;
  const isList = (v: unknown): boolean =>
    Array.isArray(v) && v.every((item) => typeof item === 'string');
  const hasIds = typeof id === 'string' && typeof object === 'string';
  return hasIds && isList(overrides) && isList(removed);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
