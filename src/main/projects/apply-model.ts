import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { isMaterialPath, materialToJson, parseMaterial } from '../../shared/materials';
import { keepIds, mergeObjects, type SavedObject } from '../../shared/merge-objects';
import { ModelError } from '../../shared/models/gltf';
import { isClipPath } from '../../shared/models/model-files';
import { splitModel, type ModelFile, type SplitModel } from '../../shared/models/split-model';
import { PREFAB_FILE_EXTENSION } from '../../shared/project';
import { asRecord } from '../../shared/records';
import {
  isImagePath,
  type TextureSettings,
  type TextureSettingsByPath,
} from '../../shared/texture-settings';
import { ASSET_FILE_EXTENSION, identify, updateReferences } from './file-changes';
import type { ModelFileContents } from './model-file';
import { isSavedObjects, type ModelRecord, type RecordedFile } from './model-records';

export interface AppliedModel {
  record: ModelRecord;
  /** Whether any file or setting is different now. */
  isChanged: boolean;
  /** The settings of images that have to change, by path. Empty ones are the defaults. */
  textures: TextureSettingsByPath;
  /** The path of the prefab, if it was written. */
  prefab: string | null;
  /** What could not be kept of the model, without what the user was told before. */
  warnings: string[];
}

/** A file that a model has now. */
interface Part {
  key: string;
  /** Where {@link splitModel} put it. */
  splitPath: string;
  contents: Uint8Array | string;
  slots?: string[];
  /** The same for the same contents. */
  identity: string;
  /** What is known about it from before. */
  known?: RecordedFile;
  /** Where it goes, below `public`. */
  path: string;
}

/**
 * Splits a model into files of the project. If that was done before, it brings those files up to date.
 * They are found again where they are now, and what was changed in the project stays as it is.
 * @param root The `public` folder.
 * @param before What is known from the last time. Without files, the model is new.
 * @param settings The settings of the images in the project.
 */
export function applyModel(
  root: string,
  before: ModelRecord,
  { model, hash }: ModelFileContents,
  settings: Readonly<TextureSettingsByPath>,
): Promise<AppliedModel> {
  const { name, folder, rootNode, files, objects } = before;
  let count = 0;
  const slots = Object.entries(files).map(([key, file]) => [key, file.slots ?? []] as const);
  const split = splitModel(model, {
    name,
    folder,
    createId: () => `new-${count++}`,
    ...(objects ? { previous: { rootNode, slots: new Map(slots) } } : {}),
  });
  return new ModelWriter(root, { ...before, hash }, split, settings).write();
}

class ModelWriter {
  /** What was recorded and is not found in the model yet, by its key in lower case. */
  private readonly missing: Map<string, [key: string, file: RecordedFile]>;
  /** Where parts are that did not go where they were meant to. */
  private readonly places = new Map<string, string>();
  /** The paths that no new file can have, in lower case. */
  private readonly taken: Set<string>;
  private readonly recorded: Record<string, RecordedFile> = {};
  private readonly textures: TextureSettingsByPath = {};
  private readonly warnings: string[] = [];
  private isChanged = false;

  constructor(
    private readonly root: string,
    private readonly before: ModelRecord,
    private readonly split: SplitModel,
    private readonly settings: Readonly<TextureSettingsByPath>,
  ) {
    const files = Object.entries(before.files);
    this.missing = new Map(files.map((entry) => [entry[0].toLowerCase(), entry]));
    this.taken = new Set(files.map(([, { path }]) => path.toLowerCase()));
  }

  async write(): Promise<AppliedModel> {
    const { files } = this.split;
    const isPrefab = ({ key }: ModelFile): boolean => key.endsWith(`.${PREFAB_FILE_EXTENSION}`);
    const isMaterial = ({ key }: ModelFile): boolean => isMaterialPath(key);
    // Images first, as materials have their paths, and the prefab has those of all others.
    const images = await this.locate(files.filter(({ key }) => isImagePath(key)));
    const materials = await this.locate(files.filter(isMaterial));
    const others = await this.locate(
      files.filter((file) => !isImagePath(file.key) && !isMaterial(file) && !isPrefab(file)),
    );
    const [prefab] = await this.locate(files.filter(isPrefab));

    const merged = prefab ? await this.mergePrefab(prefab) : null;
    const isUsed = (path: string, texts: readonly string[]): boolean =>
      texts.some((text) => text.includes(JSON.stringify(path)));
    const inPrefab = merged ? [merged.text] : [];

    const materialTexts: string[] = [];
    const changed: Part[] = [];
    for (const part of materials) {
      const now = await this.read(part.path);
      const isMissing = now === null;
      const own = isMissing ? null : identityOfMaterial(now.toString('utf8'));
      const isOutdated = isMissing
        ? !part.known || isUsed(part.path, inPrefab)
        : own !== part.identity && own === identityOf(part.known);
      if (isOutdated) changed.push(part);
      if (isOutdated || !isMissing) {
        materialTexts.push(isOutdated ? String(part.contents) : now!.toString('utf8'));
      }
    }

    for (const part of images) {
      if (await this.isOutdated(part, isUsed(part.path, materialTexts))) await this.save(part);
      this.updateSettings(part);
    }
    for (const part of others) {
      // A clip that was deleted stays away, since nothing needs it.
      const isNeeded = !isClipPath(part.key) && isUsed(part.path, inPrefab);
      if (await this.isOutdated(part, isNeeded)) await this.save(part);
    }
    for (const part of changed) await this.save(part);
    if (prefab && merged?.isChanged) await this.save({ ...prefab, contents: merged.text });
    return this.result(merged?.isChanged ? prefab!.path : null, merged?.objects);
  }

  private result(prefab: string | null, objects: SavedObject[] | undefined): AppliedModel {
    const { before, split } = this;
    // Those that are gone from the model stay, for when they come back.
    for (const [key, file] of this.missing.values()) this.recorded[key] ??= file;
    const { warnings: told = [], objects: oldObjects, ...rest } = before;
    const base = objects ?? oldObjects;
    const record: ModelRecord = {
      ...rest,
      rootNode: objects ? split.rootNode : before.rootNode,
      ...(split.warnings.length > 0 ? { warnings: split.warnings } : {}),
      files: this.recorded,
      ...(base ? { objects: base } : {}),
    };
    const warnings = split.warnings.filter((warning) => !told.includes(warning));
    return {
      record,
      isChanged: this.isChanged || Object.keys(this.textures).length > 0,
      textures: this.textures,
      prefab,
      warnings: [...warnings, ...this.warnings],
    };
  }

  // --- Finding the files again -------------------------------------------------------------------

  /**
   * Finds out which files the parts of the model are in: by their name, or if they were renamed in the
   * model, by their contents. New ones get a path that is free.
   */
  private async locate(files: readonly ModelFile[]): Promise<Part[]> {
    const parts = files.map((file): Part => {
      const { key, path, slots } = file;
      const contents =
        typeof file.contents === 'string'
          ? (updateReferences(file.contents, this.places) ?? file.contents)
          : file.contents;
      const identity =
        typeof contents === 'string' ? (identityOfMaterial(contents) ?? '') : hashOf(contents);
      return { key, splitPath: path, contents, identity, path, ...(slots ? { slots } : {}) };
    });
    const take = (part: Part, key: string): void => {
      const entry = this.missing.get(key);
      if (!entry) return;
      part.known = entry[1];
      this.missing.delete(key);
    };
    for (const part of parts) take(part, part.key.toLowerCase());
    for (const part of parts) {
      const isSame = (key: string, identity: string | undefined): boolean =>
        identity === part.identity && extensionOf(key) === extensionOf(part.key);
      if (part.known || part.identity === '') continue;
      const known = [...this.missing].filter(([key, [, file]]) => isSame(key, identityOf(file)));
      const same = parts.filter((other) => !other.known && isSame(other.key, other.identity));
      if (known.length === 1 && same.length === 1) take(part, known[0]![0]);
    }
    for (const part of parts) {
      part.path = part.known?.path ?? (await this.freePath(part));
      this.taken.add(part.path.toLowerCase());
      if (part.path !== part.splitPath) this.places.set(part.splitPath, part.path);
      const { key, known, slots, path } = part;
      const isPrefab = key.endsWith(`.${PREFAB_FILE_EXTENSION}`);
      this.recorded[key] = {
        path,
        ...(isMaterialPath(key)
          ? { material: JSON.parse(String(part.contents)) as object }
          : isPrefab
            ? {}
            : { hash: part.identity }),
        ...(slots ? { slots } : {}),
        ...(known?.texture ? { texture: known.texture } : {}),
      };
    }
    return parts;
  }

  /** The path of a new file. One that is there already is only used if it is the same. */
  private async freePath({ splitPath, contents }: Part): Promise<string> {
    const extension = extensionOf(splitPath);
    const start = splitPath.slice(0, splitPath.length - extension.length);
    for (let i = 0; ; i++) {
      const path = `${start}${i === 0 ? '' : ` ${i}`}${extension}`;
      if (this.taken.has(path.toLowerCase())) continue;
      if (!(await identify(resolve(this.root, path)))) return path;
      // From an update that was not completed.
      const now = await this.read(path).catch(() => null);
      if (now?.equals(Buffer.from(contents))) return path;
    }
  }

  // --- Changes -----------------------------------------------------------------------------------

  /** Whether a mesh, image or clip has to be written. */
  private async isOutdated(part: Part, isNeeded: boolean): Promise<boolean> {
    const { known, path, identity } = part;
    if (!known) return !(await identify(resolve(this.root, path)));
    if (!(await identify(resolve(this.root, path)))) return isNeeded;
    if (known.hash === identity) return false;
    if (!isImagePath(path)) return true;
    const now = await this.read(path);
    const hash = now && hashOf(now);
    if (hash === identity) return false;
    if (hash === null || hash === known.hash) return true;
    this.warnings.push(
      `The image ${basename(path)} was changed in the project, so it was not replaced.`,
    );
    return false;
  }

  /** Takes over the settings of an image, unless someone chose others. */
  private updateSettings({ key, splitPath, path, known }: Part): void {
    const next = this.split.textures[splitPath] ?? {};
    const old = known?.texture ?? {};
    const recorded = this.recorded[key]!;
    delete recorded.texture;
    if (Object.keys(next).length > 0) recorded.texture = next;
    const isSame = (a: Partial<TextureSettings>, b: Partial<TextureSettings>): boolean =>
      Object.keys({ ...a, ...b }).every((field) => asRecord(a)[field] === asRecord(b)[field]);
    const isChosen = known !== undefined && !isSame(this.settings[path] ?? {}, old);
    if (!isSame(next, old) && !isChosen) this.textures[path] = next;
  }

  /** Brings the prefab up to date. Null if it was deleted, or replaced by another one. */
  private async mergePrefab(
    part: Part,
  ): Promise<{ text: string; objects: SavedObject[]; isChanged: boolean } | null> {
    const { objects: base = [], id } = this.before;
    const data = asRecord(JSON.parse(String(part.contents)));
    const next = keepIds(base, data['objects'] as SavedObject[], (path, attempt) =>
      idFrom(`${id}/${path}/${attempt}`),
    );
    const toText = (value: object): string => `${JSON.stringify(value, null, 2)}\n`;
    if (!part.known) {
      return { text: toText({ ...data, objects: next }), objects: next, isChanged: true };
    }
    const now = await this.read(part.path);
    if (now === null) return { text: '', objects: next, isChanged: false };
    let own: Record<string, unknown> = {};
    try {
      own = asRecord(JSON.parse(now.toString('utf8')));
    } catch {
      // It has no objects then.
    }
    const mine = own['objects'];
    if (!isSavedObjects(mine)) throw new ModelError(`${basename(part.path)} is damaged.`);
    if (mine[0]?.id !== base[0]?.id) return { text: '', objects: next, isChanged: false };
    const merged = { ...own, objects: mergeObjects(base, mine, next) };
    const isChanged = JSON.stringify(merged) !== JSON.stringify(own);
    return { text: toText(merged), objects: next, isChanged };
  }

  // --- Files -------------------------------------------------------------------------------------

  /** Null if there is no such file. */
  private async read(path: string): Promise<Buffer | null> {
    try {
      return await readFile(resolve(this.root, path));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  private async save({ path, contents }: Pick<Part, 'path' | 'contents'>): Promise<void> {
    const file = resolve(this.root, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, contents);
    this.isChanged = true;
  }
}

function extensionOf(path: string): string {
  return ASSET_FILE_EXTENSION.exec(path)?.[0].toLowerCase() ?? '';
}

function hashOf(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** The {@link Part.identity} of a file when the model was last read. */
function identityOf(file: RecordedFile | undefined): string | undefined {
  if (!file?.material) return file?.hash;
  return identityOfMaterial(JSON.stringify(file.material)) ?? undefined;
}

/** The same for materials that look the same, however they are written. Null if it is no material. */
function identityOfMaterial(text: string): string | null {
  try {
    return materialToJson(parseMaterial(text));
  } catch {
    return null;
  }
}

/** An id that looks like the others, and is the same for the same text. */
function idFrom(text: string): string {
  const hash = hashOf(Buffer.from(text));
  return hash.replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, '$1-$2-4$3-8$4-$5');
}
