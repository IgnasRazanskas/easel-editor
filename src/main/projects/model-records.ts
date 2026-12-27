import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { SavedObject } from '../../shared/merge-objects';
import { isModelPath } from '../../shared/models/model-files';
import { fileNameProblem, isInPackages, PUBLIC_FOLDER } from '../../shared/project';
import { asRecord, isRecord } from '../../shared/records';
import type { TextureSettings } from '../../shared/texture-settings';
import { writeText } from './json-file';
import { resolveInside } from './paths';
import { SETTINGS_FOLDER } from './settings';

/** Where a project keeps what its models were split into. It is shared, like the files themselves. */
export const MODELS_FOLDER = `${SETTINGS_FOLDER}/models`;

const VERSION = 1;

/** A file that a part of a model was saved in. */
export interface RecordedFile {
  /** Where it is now, below `public`. */
  path: string;
  /** The hash of what the model has for it, unless it is a material or prefab. */
  hash?: string;
  /** See {@link ModelFile.slots}. */
  slots?: string[];
  /** For a material: what the model has for it. It tells whether someone changed the file. */
  material?: object;
  /** For an image: the settings that the model has for it, if they are not the defaults. */
  texture?: Partial<TextureSettings>;
}

/** What a model was split into when it was last read, to bring that up to date when it changes. */
export interface ModelRecord {
  version: typeof VERSION;
  id: string;
  /** The name of the model when it was imported. */
  name: string;
  /** The model, relative to the project with forward slashes. Left out if it is elsewhere. */
  source?: string;
  /** The hash of the model and the files it refers to. */
  hash: string;
  /** The folder that new parts go into, below `public`. */
  folder: string;
  /** See {@link SplitModel.rootNode}. */
  rootNode: string | null;
  /** By their {@link ModelFile.key}. */
  files: Record<string, RecordedFile>;
  /** The objects of the prefab as the model has them, with the ids they have in the prefab. */
  objects?: SavedObject[];
  /** What could not be kept, which the user was told already. */
  warnings?: string[];
}

/** The records of a project, each in a file in {@link MODELS_FOLDER}. */
export class ModelRecords {
  private readonly folder: string;
  /** What was read before, by the name of the file. */
  private known = new Map<string, { stamp: string; record: ModelRecord | null }>();

  constructor(private readonly root: string) {
    this.folder = join(root, MODELS_FOLDER);
  }

  /** @returns The records, and the files that are not a valid one. */
  async read(): Promise<{ records: ModelRecord[]; damaged: string[] }> {
    const names = await readdir(this.folder).catch(() => []);
    const next: typeof this.known = new Map();
    for (const name of names.filter((name) => name.endsWith('.json')).sort()) {
      try {
        const file = join(this.folder, name);
        const { mtimeMs, size } = await stat(file);
        const stamp = `${mtimeMs}:${size}`;
        const known = this.known.get(name);
        const isSame = known?.stamp === stamp;
        const record = isSame ? known.record : parseRecord(await readFile(file, 'utf8'), this.root);
        next.set(name, { stamp, record: record?.id === name.slice(0, -5) ? record : null });
      } catch {
        next.set(name, { stamp: '', record: null });
      }
    }
    this.known = next;
    return {
      records: [...next.values()].flatMap(({ record }) => record ?? []),
      damaged: [...next].flatMap(([name, { record }]) => (record ? [] : [name])),
    };
  }

  write(record: ModelRecord): void {
    this.known.delete(`${record.id}.json`);
    writeText(join(this.folder, `${record.id}.json`), recordToJson(record));
  }

  async delete(id: string): Promise<void> {
    await rm(join(this.folder, `${id}.json`), { force: true });
  }
}

/** With a line for each file and object, so that changes can be seen and merged. */
export function recordToJson({ files, objects, ...rest }: ModelRecord): string {
  const lines = (entries: string[]): string => `\n    ${entries.join(',\n    ')}\n  `;
  const fields = Object.entries(rest)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`);
  const parts = Object.keys(files)
    .sort()
    .map((key) => `${JSON.stringify(key)}: ${JSON.stringify(files[key])}`);
  fields.push(`"files": {${lines(parts)}}`);
  if (objects) fields.push(`"objects": [${lines(objects.map((o) => JSON.stringify(o)))}]`);
  return `{\n  ${fields.join(',\n  ')}\n}\n`;
}

const PART = /\.(?:mesh\.glb|anim\.glb|material\.json|prefab\.json|png|jpg|webp|avif)$/i;

/** Null if it is not valid. A project can come from anyone, so its paths are not trusted. */
function parseRecord(text: string, root: string): ModelRecord | null {
  const data = asRecord(JSON.parse(text));
  const { version, id, name, source, hash, folder, rootNode, files, objects, warnings } = data;
  const publicFolder = join(root, PUBLIC_FOLDER);
  const isAsset = (path: unknown): path is string =>
    typeof path === 'string' && resolveInside(publicFolder, path) !== null && !isInPackages(path);
  const isPart = ([key, value]: [string, unknown]): boolean => {
    const { path, hash, slots, material, texture } = asRecord(value);
    return (
      isAsset(path) &&
      PART.test(key) &&
      PART.exec(key)?.[0].toLowerCase() === PART.exec(path)?.[0].toLowerCase() &&
      (hash === undefined || typeof hash === 'string') &&
      (slots === undefined || isTexts(slots)) &&
      (material === undefined || isRecord(material)) &&
      (texture === undefined || isRecord(texture))
    );
  };
  const isValid =
    version === VERSION &&
    typeof id === 'string' &&
    /^[\w-]+$/.test(id) &&
    typeof name === 'string' &&
    fileNameProblem(name) === null &&
    (source === undefined ||
      (typeof source === 'string' &&
        isModelPath(source) &&
        resolveInside(root, source) !== null)) &&
    typeof hash === 'string' &&
    isAsset(folder) &&
    (rootNode === null || typeof rootNode === 'string') &&
    isRecord(files) &&
    Object.entries(files).every(isPart) &&
    (objects === undefined || isSavedObjects(objects)) &&
    (warnings === undefined || isTexts(warnings));
  return isValid ? (data as unknown as ModelRecord) : null;
}

/** Whether this is a list of objects like in a prefab file, which has a root. */
export function isSavedObjects(value: unknown): value is SavedObject[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((object: unknown) => {
      const { id, name, parent, components } = asRecord(object);
      return (
        typeof id === 'string' &&
        typeof name === 'string' &&
        (parent === null || typeof parent === 'string') &&
        Array.isArray(components) &&
        components.every((component) => typeof asRecord(component)['type'] === 'string')
      );
    })
  );
}

function isTexts(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((text) => typeof text === 'string');
}
