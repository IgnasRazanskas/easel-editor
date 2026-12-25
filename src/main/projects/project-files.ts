import { createHash } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileNameProblem, PUBLIC_FOLDER } from '../../shared/project';
import type { InstallResult, ListedFile } from '../../shared/project-files';
import { resolveInside } from './paths';

/** What belongs to Git, npm and Easel, wherever it is in a project. */
const CLOSED_FOLDERS = ['.git', '.easel', 'node_modules'];
/** What Easel replaces when it updates the files of a game. */
const EASEL_FILES = ['easel-packages.mjs', 'src/easel'];

/**
 * The files of a project outside of `public/`, for packages that extend the editor. All paths are
 * relative to the project, and all errors are messages for the author of the package.
 */
export class ProjectFiles {
  constructor(private readonly root: string) {}

  async read(path: string): Promise<Uint8Array> {
    const file = this.locate(path);
    try {
      return new Uint8Array(await readFile(file));
    } catch (error) {
      throw new Error(`There is no file ${path} in the project, or it cannot be read.`, {
        cause: error,
      });
    }
  }

  /** Writes a file, and the folders it is in. */
  async write(path: string, contents: string | Uint8Array): Promise<void> {
    const file = this.locateToWrite(path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, contents);
  }

  /**
   * The files in a folder. None if there is no such folder.
   * @param folder Empty for the project itself.
   * @param isDeep Whether those in the folders in it belong to them.
   */
  async list(folder: string, isDeep = true): Promise<ListedFile[]> {
    const start = this.locate(folder, true);
    const describe = async (file: string): Promise<ListedFile | null> => {
      const path = this.pathOf(file);
      return isClosed(path) || isPublic(path) ? null : { path, size: (await stat(file)).size };
    };
    return listFiles(start, describe, isDeep);
  }

  /** The absolute path of a file or folder that can be deleted. */
  locateToRemove(path: string): string {
    const file = this.locateToWrite(path);
    if (!existsSync(file)) throw new Error(`There is no file ${path} in the project.`);
    return file;
  }

  /**
   * Copies the files of a folder to the project. What someone made or changed there stays as it is.
   * @param from The absolute path of the folder.
   * @param to Empty for the project itself.
   * @param known What the package put there before: a code for the contents, by path. What it puts
   *   there now is added to it, also if it is only a part because of an error.
   * @param replaces Whether files that someone made or changed are replaced too.
   */
  async install(
    from: string,
    to: string,
    known: Record<string, string>,
    replaces = false,
  ): Promise<InstallResult> {
    const files = await listFiles(from, (file) =>
      Promise.resolve({ file, path: slashed(join(to, relative(from, file))) }),
    );
    if (files.length === 0) throw new Error(`There are no files in ${from}.`);
    // Before anything is written, so that a path that is not allowed changes nothing.
    const targets = files.map(({ path }) => this.locateToWrite(path));
    const result: InstallResult = { added: [], updated: [], kept: [] };
    for (const [i, { file, path }] of files.entries()) {
      const target = targets[i]!;
      try {
        const contents = await readFile(file);
        const code = codeOf(contents);
        const present = existsSync(target) ? codeOf(await readFile(target)) : null;
        const isKept = present !== null && present !== code && present !== known[path];
        if (isKept && !replaces) {
          result.kept.push(path);
          continue;
        }
        if (present !== code) {
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, contents);
          (present === null ? result.added : result.updated).push(path);
        }
        known[path] = code;
      } catch (error) {
        const done = i === 0 ? 'Nothing was changed' : `${i} of ${files.length} files are done`;
        throw new Error(
          `${path} could not be written: ${(error as Error).message} ${done}. Try again to go on.`,
          { cause: error },
        );
      }
    }
    return result;
  }

  private locateToWrite(path: string): string {
    const file = this.locate(path);
    const inside = this.pathOf(file);
    const wrong = inside
      .split('/')
      .map((name) => fileNameProblem(name.replace(/^\.+(?=[^.])/, '')))
      .find((problem) => problem !== null);
    if (wrong !== undefined) throw new Error(`${path} cannot be written. ${wrong}`);
    if (EASEL_FILES.some((own) => isIn(own, inside))) {
      throw new Error(`${path} belongs to Easel, which replaces it when it updates the project.`);
    }
    return file;
  }

  /** @param isFolder Whether it can be the project itself. */
  private locate(path: string, isFolder = false): string {
    const root = resolve(this.root);
    const file = resolveInside(root, path);
    if (file === null) throw new Error(`${path} is not in this project.`);
    if (file === root && !isFolder) throw new Error('A path is missing.');
    // Also where links and short names of Windows lead to.
    let existing = file;
    while (!existsSync(existing)) existing = dirname(existing);
    const realRoot = realpathSync.native(root);
    const real = resolveInside(realRoot, realpathSync.native(existing));
    if (real === null) throw new Error(`${path} leads out of this project.`);
    for (const inside of [slashed(relative(root, file)), slashed(relative(realRoot, real))]) {
      if (isPublic(inside)) {
        throw new Error(`${path} is in public/. Use easel.assets for files of the game.`);
      }
      if (isClosed(inside)) {
        throw new Error(`${path} belongs to Git, npm or Easel, so packages cannot use it.`);
      }
    }
    return file;
  }

  private pathOf(file: string): string {
    return slashed(relative(resolve(this.root), file));
  }
}

/** The files of a linked package, for packages that others build on. They are only read. */
export class PackageFiles {
  constructor(
    private readonly name: string,
    private readonly root: string,
  ) {}

  /** The files in a folder and in those in it. None if there is no such folder. */
  async list(folder: string): Promise<ListedFile[]> {
    const start = this.locate(folder);
    return listFiles(start, async (file) => ({
      path: slashed(relative(this.root, file)),
      size: (await stat(file)).size,
    }));
  }

  async read(path: string): Promise<Uint8Array> {
    const file = this.locate(path);
    try {
      return new Uint8Array(await readFile(file));
    } catch (error) {
      throw new Error(`There is no file ${path} in the package ${this.name}.`, { cause: error });
    }
  }

  /** The absolute path of something in the package, also if it is not there. */
  locate(path: string): string {
    const file = resolveInside(this.root, path);
    const isInside =
      file !== null &&
      (!existsSync(file) || resolveInside(realpathSync(this.root), realpathSync(file)) !== null);
    if (!isInside) throw new Error(`${path} is not in the package ${this.name}.`);
    return file;
  }
}

function slashed(path: string): string {
  return path.replaceAll('\\', '/');
}

/** Windows and macOS ignore case in the names of files. */
function isIn(folder: string, path: string): boolean {
  return `${path.toLowerCase()}/`.startsWith(`${folder}/`);
}

function isPublic(path: string): boolean {
  return isIn(PUBLIC_FOLDER.replace(/\/$/, ''), path);
}

function isClosed(path: string): boolean {
  return path.split('/').some((name) => CLOSED_FOLDERS.includes(name.toLowerCase()));
}

/** Marks a folder that a tool can make again, such as the `target` of Cargo. */
const CACHE_MARK = 'CACHEDIR.TAG';

/**
 * Describes the files in a folder, in the order of their names. Links are left out, and folders with
 * {@link CACHE_MARK}, which have very many files that nobody made.
 */
async function listFiles<T>(
  folder: string,
  describe: (file: string) => Promise<T | null>,
  isDeep = true,
): Promise<T[]> {
  if (!existsSync(folder)) return [];
  const found: T[] = [];
  const entries = await readdir(folder, { withFileTypes: true });
  if (entries.some(({ name }) => name === CACHE_MARK)) return [];
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      // They can have very many files, and none that a package can use.
      if (isDeep && !isClosed(entry.name)) found.push(...(await listFiles(path, describe)));
    } else if (entry.isFile()) {
      const item = await describe(path);
      if (item !== null) found.push(item);
    }
  }
  return found;
}

/** The same for a text with the line endings of any system, as Git can change those. */
function codeOf(contents: Buffer): string {
  const isText = !contents.includes(0);
  const same = isText ? contents.toString('latin1').replaceAll('\r\n', '\n') : contents;
  return createHash('sha256').update(same).digest('hex').slice(0, 16);
}
