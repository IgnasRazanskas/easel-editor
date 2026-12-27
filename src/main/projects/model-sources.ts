import { join, isAbsolute, relative, resolve } from 'node:path';
import { mapTexts } from '../../shared/scripts';
import { movedPath, PUBLIC_FOLDER, type FileMove, type ModelUpdate } from '../../shared/project';
import { asRecord } from '../../shared/records';
import type { TextureSettingsByPath } from '../../shared/texture-settings';
import { createPrivateFolder, privateFolder } from '../claude/private-folder';
import { applyModel } from './apply-model';
import { identify, isInside, updateReferences } from './file-changes';
import { readJson, writeJson } from './json-file';
import { readModelFile, stampOf, whyNotRead } from './model-file';
import { ModelRecords, type ModelRecord } from './model-records';
import { resolveInside } from './paths';

/** The folder in `.easel` for what only this computer knows about the models. */
const FOLDER = 'model-files';
/** A model that cannot be read is not damaged if it was saved this recently: that still goes on. */
const UNFINISHED_MS = 3000;

/** A model that was split into files of the project. */
export interface ImportedModel {
  record: ModelRecord;
  /** The absolute path of the model. */
  path: string;
  /** The absolute paths of the files it refers to. */
  parts: string[];
  /** See {@link stampOf}. */
  stamp: string;
}

/** How a model was when it was last looked at. */
interface Seen {
  /** The absolute path of the model, if it is not in the project. */
  path?: string;
  /** The files it refers to, relative to its folder. */
  parts: string[];
  stamp: string;
}

/** The settings of the images in the project. */
export interface TextureFile {
  read(): Promise<TextureSettingsByPath>;
  write(settings: TextureSettingsByPath): Promise<void>;
}

export interface ModelsUpdated {
  updated: ModelUpdate[];
  /** Why models could not be updated, for the user. */
  problems: string[];
  /** Whether a model is still being saved, so it is worth looking again soon. */
  isUnfinished: boolean;
}

/**
 * Knows which files of the project came from which model, and brings them up to date when that model
 * was saved again.
 */
export class ModelSources {
  private readonly records: ModelRecords;
  private readonly seenFile: string;
  private readonly publicFolder: string;
  private seen: Map<string, Seen> | null = null;

  constructor(
    private readonly root: string,
    private readonly textures: TextureFile,
  ) {
    this.records = new ModelRecords(root);
    this.seenFile = join(privateFolder(root, FOLDER), 'files.json');
    this.publicFolder = join(root, PUBLIC_FOLDER);
  }

  /**
   * Remembers what models were split into, to update that later. Not for those on a network address,
   * see {@link readSeen}.
   */
  remember(models: readonly ImportedModel[]): void {
    if (models.length === 0) return;
    const seen = this.readSeen();
    for (const { record, path, parts, stamp } of models) {
      const isInProject = isInside(this.root, path);
      if (!isInProject && isOnNetwork(path)) continue;
      const source = relative(this.root, path).replaceAll('\\', '/');
      this.records.write(isInProject ? { ...record, source } : record);
      seen.set(record.id, {
        ...(isInProject ? {} : { path }),
        parts: parts.map((part) => relative(resolve(path, '..'), part).replaceAll('\\', '/')),
        stamp,
      });
    }
    this.writeSeen();
  }

  /** Updates the files of all models that changed since they were last looked at. */
  async update(): Promise<ModelsUpdated> {
    const { records, damaged } = await this.records.read();
    const result: ModelsUpdated = { updated: [], problems: [], isUnfinished: false };
    for (const name of damaged) {
      result.problems.push(
        `.easel/models/${name} is damaged, so the files of its model are not updated anymore.`,
      );
    }
    let isSeen = false;
    for (const record of records) isSeen = (await this.updateModel(record, result)) || isSeen;
    if (isSeen) this.writeSeen();
    return result;
  }

  /** @returns Whether there is something new to remember about the model. */
  private async updateModel(record: ModelRecord, result: ModelsUpdated): Promise<boolean> {
    const seen = this.readSeen();
    const last = seen.get(record.id);
    const path = record.source === undefined ? last?.path : resolve(this.root, record.source);
    if (path === undefined) return false;
    const folder = resolve(path, '..');
    const known = (last?.parts ?? []).flatMap((part) => resolveInside(folder, part) ?? []);
    const stamp = await stampOf(path, known);
    if (stamp === null || stamp === last?.stamp) return false;

    const shown = path.slice(folder.length).replace(/^[\\/]/, '');
    const parts = new Set<string>();
    try {
      const file = await readModelFile(path, parts);
      if (file.hash !== record.hash && (await this.hasFiles(record))) {
        const settings = await this.textures.read();
        const applied = await applyModel(this.publicFolder, record, file, settings);
        if (Object.keys(applied.textures).length > 0) {
          await this.textures.write(withTextures(settings, applied.textures));
        }
        this.records.write(applied.record);
        const warnings = applied.warnings.map((warning) => `${shown}: ${warning}`);
        if (applied.isChanged || warnings.length > 0) {
          result.updated.push({ name: record.name, prefab: applied.prefab, warnings });
        }
        // Other files of the model may still follow.
        result.isUnfinished ||= isRecent(file.stamp);
      }
      const names = [...parts].map((part) => relative(folder, part).replaceAll('\\', '/'));
      seen.set(record.id, {
        ...(record.source === undefined ? { path } : {}),
        parts: names,
        stamp: file.stamp,
      });
      return true;
    } catch (error) {
      if (isRecent(stamp)) result.isUnfinished = true;
      else {
        result.problems.push(
          `${shown} was saved again, but ${record.name} could not be updated. ${whyNotRead(error)}`,
        );
      }
      return false;
    }
  }

  /** Whether any of the files is still there. If none is, nobody wants the model back. */
  private async hasFiles({ files }: ModelRecord): Promise<boolean> {
    for (const { path } of Object.values(files)) {
      if (await identify(resolve(this.publicFolder, path))) return true;
    }
    return false;
  }

  /**
   * Finds the files again after some were moved or renamed.
   * @param files The new paths of files by their old ones, below `public`.
   */
  async followMoves(files: ReadonlyMap<string, string>, moves: readonly FileMove[]): Promise<void> {
    if (moves.length === 0) return;
    const { records } = await this.records.read();
    const follow = (path: string): string => files.get(path) ?? path;
    for (const record of records) {
      const { source, folder, objects } = record;
      const inPublic = source?.startsWith(PUBLIC_FOLDER)
        ? source.slice(PUBLIC_FOLDER.length)
        : undefined;
      const next: ModelRecord = {
        ...record,
        ...(inPublic === undefined ? {} : { source: PUBLIC_FOLDER + follow(inPublic) }),
        folder: movedPath(folder, moves),
        files: Object.fromEntries(
          Object.entries(record.files).map(([key, file]) => {
            const material = file.material && mapTexts(file.material, follow);
            return [key, { ...file, path: follow(file.path), ...(material ? { material } : {}) }];
          }),
        ),
      };
      const moved = objects && updateReferences(JSON.stringify({ objects }), files);
      if (moved) next.objects = (JSON.parse(moved) as Required<ModelRecord>).objects;
      if (JSON.stringify(next) !== JSON.stringify(record)) this.records.write(next);
    }
  }

  /** Forgets the models of which nothing is left, after files were deleted. */
  async forgetDeleted(): Promise<void> {
    const { records } = await this.records.read();
    const seen = this.readSeen();
    let isForgotten = false;
    for (const record of records) {
      if (await this.hasFiles(record)) continue;
      await this.records.delete(record.id);
      isForgotten = seen.delete(record.id) || isForgotten;
    }
    if (isForgotten) this.writeSeen();
  }

  // --- What this computer knows ------------------------------------------------------------------

  private readSeen(): Map<string, Seen> {
    if (this.seen) return this.seen;
    this.seen = new Map();
    for (const [id, value] of Object.entries(asRecord(readJson(this.seenFile)))) {
      const { path, parts, stamp } = asRecord(value);
      if (typeof stamp !== 'string' || !Array.isArray(parts)) continue;
      // The file could come with a project from someone else. Asking another computer for a file can
      // tell it who the user is.
      const isLocal = typeof path === 'string' && isAbsolute(path) && !isOnNetwork(path);
      this.seen.set(id, {
        ...(isLocal ? { path } : {}),
        parts: parts.filter((part) => typeof part === 'string'),
        stamp,
      });
    }
    return this.seen;
  }

  private writeSeen(): void {
    try {
      createPrivateFolder(this.root, FOLDER);
      writeJson(this.seenFile, Object.fromEntries(this.readSeen()));
    } catch (error) {
      // Then the models are only read once more next time.
      console.error(error);
    }
  }
}

/** Changes the settings of some images. Empty ones are the defaults, which are left out. */
export function withTextures(
  settings: Readonly<TextureSettingsByPath>,
  changes: Readonly<TextureSettingsByPath>,
): TextureSettingsByPath {
  const all = Object.entries({ ...settings, ...changes });
  return Object.fromEntries(all.filter(([, value]) => Object.keys(value).length > 0));
}

function isOnNetwork(path: string): boolean {
  return /^[\\/]{2}/.test(path);
}

/** Whether one of the files with this stamp was saved only just now. */
function isRecent(stamp: string): boolean {
  return stamp
    .split(' ')
    .some((file) => Math.abs(Date.now() - Number.parseFloat(file)) < UNFINISHED_MS);
}
