import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { isCodeFile } from '../../shared/code-files';
import { toFileName } from '../../shared/models/file-names';
import { ModelError, readModel } from '../../shared/models/gltf';
import { isModelPath } from '../../shared/models/model-files';
import { splitModel } from '../../shared/models/split-model';
import { isInScripts, SCRIPTS_FOLDER } from '../../shared/project';
import type { TextureSettingsByPath } from '../../shared/texture-settings';
import { identify, inside, isInside, isTakenByScripts } from './file-changes';

/** What importing files did. Paths are relative to the `public` folder. */
export interface Imported {
  /** The files and folders that were added, not what is in those folders. */
  added: string[];
  /** The settings of the images that models came with. */
  textures: TextureSettingsByPath;
  /** What of a model could not be kept. */
  warnings: string[];
  /** Why some files were not imported. */
  problems: string[];
}

/** A file to import. */
interface Source {
  /** The absolute path it is at. */
  path: string;
  /** The folder it goes into. */
  folder: string;
  /** Whether it is one of those asked for, and not in a folder that was. */
  isTop: boolean;
}

/** 3D files that programs keep their own work in, or that have no materials worth reading. */
const OTHER_MODELS = /\.(?:3ds|blend|dae|fbx|max|obj|stl|usd[acz]?)$/i;

/** Files that the system puts into folders. */
const SYSTEM_FILES: ReadonlySet<string> = new Set(['thumbs.db', 'desktop.ini', 'node_modules']);

/** Everything from the first dot of an extension that has two, such as `.mesh.glb`. */
const EXTENSION = /(?:\.(?:scene|prefab|material|animgraph)\.json|\.(?:mesh|anim)\.glb|\.[^.]+)$/i;

/**
 * Copies files and folders from anywhere on the computer into the project. Models are split into
 * files of their own. Nothing in the project is replaced: what has a name that is taken gets a
 * number.
 * @param root The `public` folder.
 * @param sources Absolute paths.
 * @param folder Where to put them, relative to `root`.
 */
export function importFiles(
  root: string,
  sources: readonly string[],
  folder: string,
): Promise<Imported> {
  return new Importer(root).import(sources, folder);
}

class Importer {
  private readonly result: Imported = { added: [], textures: {}, warnings: [], problems: [] };
  /** Files that a model is made of. They became part of its meshes and images. */
  private readonly partsOfModels = new Set<string>();

  constructor(private readonly root: string) {}

  async import(sources: readonly string[], folder: string): Promise<Imported> {
    const isTopFolder = folder === '' || folder === SCRIPTS_FOLDER;
    if (!isTopFolder) inside(this.root, folder); // throws if it is elsewhere
    const files: Source[] = [];
    for (const source of sources) files.push(...(await this.collect(resolve(source), folder)));
    // Models first, to know which of the other files belong to them.
    for (const file of files.filter(({ path }) => isModelPath(path))) await this.importModel(file);
    for (const file of files.filter(({ path }) => !isModelPath(path))) await this.copy(file);
    return this.result;
  }

  /** The files at a path: itself, or everything in it. Creates the folders they go into. */
  private async collect(path: string, folder: string): Promise<Source[]> {
    const name = basename(path);
    let isFolder: boolean;
    try {
      isFolder = (await stat(path)).isDirectory();
    } catch {
      this.result.problems.push(`${name} cannot be read.`);
      return [];
    }
    if (!isFolder) return [{ path, folder, isTop: true }];
    const target = resolve(this.root, folder);
    if (path === target || isInside(path, target)) {
      this.result.problems.push(`${name} cannot be copied into itself.`);
      return [];
    }
    const added = await this.freePath(folder, toFileName(name), '');
    this.result.added.push(added);
    return this.collectFolder(path, added);
  }

  private async collectFolder(path: string, folder: string): Promise<Source[]> {
    await mkdir(resolve(this.root, folder), { recursive: true });
    const files: Source[] = [];
    for (const entry of await readdir(path, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || SYSTEM_FILES.has(entry.name.toLowerCase())) continue;
      const source = join(path, entry.name);
      if (entry.isDirectory()) {
        files.push(...(await this.collectFolder(source, `${folder}/${toFileName(entry.name)}`)));
      } else if (entry.isFile()) {
        files.push({ path: source, folder, isTop: false });
      }
    }
    return files;
  }

  private async copy({ path, folder, isTop }: Source): Promise<void> {
    if (this.partsOfModels.has(path)) return;
    const name = basename(path);
    const problem = this.whyNotCopied(name, folder);
    if (problem !== null) {
      this.result.problems.push(problem);
      return;
    }
    const [extension = ''] = EXTENSION.exec(name) ?? [];
    const base = name.slice(0, name.length - extension.length);
    const target = await this.freePath(folder, toFileName(base), extension);
    try {
      await mkdir(resolve(this.root, folder), { recursive: true });
      await copyFile(path, resolve(this.root, target));
      if (isTop) this.result.added.push(target);
    } catch (error) {
      this.result.problems.push(`${name} could not be copied: ${(error as Error).message}`);
    }
  }

  private whyNotCopied(name: string, folder: string): string | null {
    if (OTHER_MODELS.test(name)) {
      return `${name} cannot be used. Save the model as .glb in the program it was made with.`;
    }
    if (isInScripts(folder) && !isCodeFile(name)) {
      return `${name} cannot be in the scripts folder, which is only for code.`;
    }
    return name.startsWith('.') ? `${name} is a hidden file, so it was left out.` : null;
  }

  /** Splits a model into a folder that is named after it. */
  private async importModel({ path, folder, isTop }: Source): Promise<void> {
    const file = basename(path);
    if (isInScripts(folder)) {
      this.result.problems.push(`${file} cannot be in the scripts folder, which is only for code.`);
      return;
    }
    const name = toFileName(file.replace(EXTENSION, ''));
    try {
      const model = await readModel(await readFile(path), (part) => this.readPart(path, part));
      const target = await this.freePath(folder, name, '');
      const split = splitModel(model, { name, folder: target, createId: randomUUID });
      await mkdir(resolve(this.root, target), { recursive: true });
      for (const part of split.files) {
        await writeFile(resolve(this.root, part.path), part.contents, { flag: 'wx' });
      }
      Object.assign(this.result.textures, split.textures);
      this.result.warnings.push(...split.warnings.map((warning) => `${file}: ${warning}`));
      if (isTop) this.result.added.push(target);
    } catch (error) {
      this.result.problems.push(`${file} could not be imported. ${reasonOf(error)}`);
    }
  }

  /** Reads a file that a `.gltf` refers to, such as its `.bin`. It has to be in the same folder. */
  private async readPart(model: string, part: string): Promise<Uint8Array> {
    const folder = dirname(model);
    const path = resolve(folder, part);
    if (!isInside(folder, path)) throw new ModelError(`${part}, which it uses, is elsewhere.`);
    try {
      const contents = await readFile(path);
      this.partsOfModels.add(path);
      return contents;
    } catch {
      throw new ModelError(`${part}, which it uses, is not next to it.`);
    }
  }

  /** A path that nothing has yet, with a number if needed: `Robot`, `Robot 1`, `Robot 2`. */
  private async freePath(folder: string, name: string, extension: string): Promise<string> {
    for (let i = 0; ; i++) {
      const file = `${name}${i === 0 ? '' : ` ${i}`}${extension}`;
      const path = folder === '' ? file : `${folder}/${file}`;
      const full = resolve(this.root, path);
      if (!isTakenByScripts(this.root, full) && !(await identify(full))) return path;
    }
  }
}

function reasonOf(error: unknown): string {
  const isKnown = error instanceof ModelError || (error as NodeJS.ErrnoException).code;
  return isKnown ? (error as Error).message : 'It is damaged.';
}
