// Puts finished builds where the user wants them, all of them or none.
import { existsSync } from 'node:fs';
import { cp, mkdir, open, readdir, rm, rmdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { move } from './move';

/** Something that is put in one place. {@link placeAll} calls these in turn. */
export interface Placement {
  /** Puts the new next to what is there, which can take a while. Nothing changes yet. */
  prepare(): Promise<void>;
  /** Puts the new in place of the old, which it keeps. */
  swap(): Promise<void>;
  /** Puts the old back after {@link swap}, also one that did only a part. */
  undo(): Promise<void>;
  /** Deletes what is not needed anymore, whatever happened. */
  finish(): Promise<void>;
}

/** Next to what they replace, and hidden from most web servers. */
const NEW = '.easel-new';
const OLD = '.easel-old';

/**
 * Replaces several builds at once. If anything goes wrong, all of them are as before.
 * @param confirm Done when all are in place. If it fails, everything goes back.
 */
export async function placeAll(
  placements: readonly Placement[],
  confirm: () => Promise<void>,
): Promise<void> {
  const swapped: Placement[] = [];
  try {
    for (const placement of placements) await placement.prepare();
    for (const placement of placements) {
      swapped.push(placement);
      await placement.swap();
    }
    await confirm();
  } catch (error) {
    const problems: string[] = [];
    for (const placement of swapped.reverse()) {
      await placement.undo().catch((problem: unknown) => problems.push((problem as Error).message));
    }
    if (problems.length === 0) throw error;
    const text = [(error as Error).message, ...problems].join('\n');
    throw new Error(text, { cause: error });
  } finally {
    for (const placement of placements) await placement.finish();
  }
}

/**
 * Fills a folder with a build. What was in it goes, apart from hidden entries such as `.git`. It moves
 * one file at a time, as Windows does not move folders that a program watches, such as the server of
 * the Play windows.
 */
export class FolderPlacement implements Placement {
  private readonly fresh: string;
  private readonly old: string;
  private readonly moved: string[] = [];
  private readonly placed: string[] = [];
  /** The outermost folder that had to be made. */
  private made: string | undefined;
  private isDone = false;
  private keepsOld = false;

  /**
   * @param name What it is, for messages: the server, for example.
   * @param source The folder with the build, with a {@link BUILD_MARKER} in it, or what puts the build
   *   into an empty folder.
   */
  constructor(
    private readonly name: string,
    private readonly folder: string,
    private readonly source: string | ((folder: string) => Promise<void>),
  ) {
    this.fresh = join(folder, NEW);
    this.old = join(folder, OLD);
  }

  async prepare(): Promise<void> {
    this.made = await mkdir(this.folder, { recursive: true });
    // Left by an editor that was closed meanwhile.
    await this.clean(this.fresh);
    await this.clean(this.old);
    const { source, fresh } = this;
    if (typeof source === 'string') return cp(source, fresh, { recursive: true });
    await mkdir(fresh);
    await source(fresh);
  }

  async swap(): Promise<void> {
    const added = await listFiles(this.fresh);
    const present = await listFiles(this.folder, (name) => !name.startsWith('.'));
    // Of hidden ones, only those that are new too.
    const hidden = added.filter((path) => path.startsWith('.') && existsSync(this.at(path)));
    const replaced = [...present, ...hidden];
    try {
      for (const path of replaced) await checkNotRunning(this.at(path));
      for (const path of replaced) {
        await moveTo(this.at(path), join(this.old, path));
        this.moved.push(path);
      }
      await this.removeEmpty();
      for (const path of added) {
        await moveTo(join(this.fresh, path), this.at(path));
        this.placed.push(path);
      }
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') throw error;
      throw new Error(
        `Cannot replace ${this.name} in ${this.folder}. If it is running, or a program has a file of ` +
          'it open, stop that and build again.',
        { cause: error },
      );
    }
    this.isDone = true;
  }

  async undo(): Promise<void> {
    this.isDone = false;
    try {
      for (const path of this.placed) await rm(this.at(path), { force: true, maxRetries: 5 });
      await this.removeEmpty();
      for (const path of this.moved) await moveTo(join(this.old, path), this.at(path));
    } catch (error) {
      this.keepsOld = true;
      throw new Error(
        `What was in ${this.folder} before could not be put back. It is in ${this.old} now.`,
        { cause: error },
      );
    }
  }

  async finish(): Promise<void> {
    // What stays behind is deleted by the next build.
    await this.clean(this.fresh).catch(console.error);
    if (!this.keepsOld) await this.clean(this.old).catch(console.error);
    await this.removeEmpty();
    if (this.isDone || this.made === undefined) return;
    for (let folder = this.folder; ; folder = dirname(folder)) {
      const isEmpty = await rmdir(folder).then(
        () => true,
        () => false,
      );
      if (!isEmpty || folder === this.made) return;
    }
  }

  private at(path: string): string {
    return join(this.folder, path);
  }

  private clean(folder: string): Promise<void> {
    return rm(folder, { recursive: true, force: true, maxRetries: 5 });
  }

  /** Deletes the folders that nothing is left in. One that is watched may stay until later. */
  private async removeEmpty(): Promise<void> {
    const entries = await readdir(this.folder, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith('.'))
        await removeEmpty(this.at(entry.name));
    }
  }
}

/** Puts a file in a place, such as a zip file. */
export class FilePlacement implements Placement {
  private readonly fresh: string;
  private readonly old: string;
  private made: string | undefined;
  private hadOld = false;
  private isDone = false;

  /** @param write Writes the file to a path next to where it belongs. */
  constructor(
    private readonly path: string,
    private readonly write: (path: string) => Promise<void>,
  ) {
    this.fresh = path + NEW;
    this.old = path + OLD;
  }

  async prepare(): Promise<void> {
    this.made = await mkdir(dirname(this.path), { recursive: true });
    await this.write(this.fresh);
  }

  async swap(): Promise<void> {
    try {
      if (existsSync(this.path)) {
        await rm(this.old, { force: true });
        await move(this.path, this.old);
        this.hadOld = true;
      }
      await move(this.fresh, this.path);
    } catch (error) {
      throw new Error(`Cannot replace ${this.path}. If a program has it open, close that.`, {
        cause: error,
      });
    }
    this.isDone = true;
  }

  async undo(): Promise<void> {
    if (this.isDone) await rm(this.path, { force: true, maxRetries: 5 });
    this.isDone = false;
    if (this.hadOld) await move(this.old, this.path);
    this.hadOld = false;
  }

  async finish(): Promise<void> {
    await rm(this.fresh, { force: true, maxRetries: 5 }).catch(console.error);
    if (this.isDone) await rm(this.old, { force: true, maxRetries: 5 }).catch(console.error);
    else if (this.made !== undefined) await removeEmpty(this.made);
  }
}

async function moveTo(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  await move(from, to);
}

/** Windows moves a program that runs, but it would go on with files that are not its own. */
async function checkNotRunning(file: string): Promise<void> {
  if (process.platform !== 'win32' || !file.toLowerCase().endsWith('.exe')) return;
  await (await open(file, 'r+')).close();
}

/** Deletes a folder if there are only empty folders in it. */
async function removeEmpty(folder: string): Promise<void> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isDirectory()) await removeEmpty(join(folder, entry.name));
  }
  await rmdir(folder).catch(() => undefined);
}

/** All files and links below a folder, relative to it. */
async function listFiles(
  folder: string,
  filter: (name: string) => boolean = () => true,
): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (!filter(entry.name)) continue;
    if (!entry.isDirectory()) found.push(entry.name);
    else {
      const inside = await listFiles(join(folder, entry.name));
      found.push(...inside.map((path) => join(entry.name, path)));
    }
  }
  return found;
}
