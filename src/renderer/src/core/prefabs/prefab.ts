import type { ProjectFile } from '../../../../shared/project';
import { PREFAB_FILE_EXTENSION } from '../../../../shared/project';
import type { ScriptSchema } from '../project-library';
import type { GameObjectData } from '../serialization';

const PREFAB_FORMAT = 'easel-prefab';
const PREFAB_FORMAT_VERSION = 1;

/** A prefab cannot be read or used the way it was asked to. The message is meant for the user. */
export class PrefabError extends Error {
  override name = 'PrefabError';
}

/** How an object of a prefab instance is saved. */
export interface PrefabLinkData {
  /** Id of the prefab. */
  id: string;
  /** Id of the object in the prefab. */
  object: string;
  /**
   * What differs from the prefab: `name`, a property such as `camera.fov`, or a component such
   * as `camera` that only one of them has. Left out if the prefab was missing when it was saved;
   * then everything counts as different.
   */
  overrides?: string[];
  /** On the root: ids of the prefab's objects that were deleted from the instance. */
  removed?: string[];
}

/** Finds a prefab by its id. */
export type PrefabLookup = (id: string) => Prefab | undefined;

/**
 * A GameObject with its children, saved as an asset to be placed in scenes many times.
 *
 * A prefab's objects can themselves be instances of other prefabs. If its root is one, the
 * prefab is a variant of that other prefab. Nothing else is special about variants, so they can
 * have variants too.
 */
export class Prefab {
  /** The id of the root object, so a prefab stays the same when its file is renamed or moved. */
  readonly id: string;
  readonly name: string;
  private readonly byId: ReadonlyMap<string, GameObjectData>;

  /**
   * @param path File below the project's `public` folder.
   * @param objects The root followed by its descendants, parents first.
   */
  constructor(
    readonly path: string,
    readonly objects: readonly GameObjectData[],
  ) {
    const [root, ...rest] = objects;
    if (!root || root.parent !== null || rest.some((o) => o.parent === null)) {
      throw new PrefabError('A prefab must have exactly one root object');
    }
    this.id = root.id;
    this.name = prefabNameFromPath(path);
    this.byId = new Map(objects.map((o) => [o.id, o]));
  }

  /** Id of the prefab this one is a variant of, or null if it is not a variant. */
  get base(): string | null {
    return this.objects[0]?.prefab?.id ?? null;
  }

  find(id: string): GameObjectData | undefined {
    return this.byId.get(id);
  }

  /** Ids of the prefabs that this one has instances of. */
  dependencies(): Set<string> {
    return new Set(this.objects.flatMap((o) => (o.prefab ? [o.prefab.id] : [])));
  }
}

/** `prefabs/Enemy.prefab.json` → `Enemy`. */
export function prefabNameFromPath(path: string): string {
  const file = path.split('/').pop() ?? path;
  return file.slice(0, -(PREFAB_FILE_EXTENSION.length + 1)) || 'Prefab';
}

/** Reads a prefab file. Its objects are only checked when they are built. */
export function parsePrefab({ path, contents }: ProjectFile): Prefab {
  let data: unknown;
  try {
    data = JSON.parse(contents);
  } catch (error) {
    throw new PrefabError(`Not valid JSON: ${(error as Error).message}`);
  }
  const { format, version, objects } = (data ?? {}) as Record<string, unknown>;
  if (format !== PREFAB_FORMAT) throw new PrefabError('Not an Easel prefab');
  if (typeof version !== 'number' || version < 1 || version > PREFAB_FORMAT_VERSION) {
    throw new PrefabError(`Unsupported prefab version ${String(version)}`);
  }
  if (!Array.isArray(objects) || !objects.every((o) => typeof o === 'object' && o !== null)) {
    throw new PrefabError('objects must be a list of objects');
  }
  return new Prefab(path, objects as GameObjectData[]);
}

/** @param scripts Attribute types of the scripts in the prefab, for the game. */
export function prefabToJSON(prefab: Prefab, scripts: Record<string, ScriptSchema>): string {
  const data = {
    format: PREFAB_FORMAT,
    version: PREFAB_FORMAT_VERSION,
    ...(Object.keys(scripts).length > 0 ? { scripts } : {}),
    objects: prefab.objects,
  };
  return `${JSON.stringify(data, null, 2)}\n`;
}
