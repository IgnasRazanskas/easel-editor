import { renameSync, rmSync } from 'node:fs';
import { open, readFile, stat, type FileHandle } from 'node:fs/promises';
import { basename, join, relative, resolve, sep } from 'node:path';
import type { RecoveredDocument, RecoveryInfo, RecoveryKind, RecoveryPart } from '../../shared/ipc';
import { asRecord } from '../../shared/records';
import { createPrivateFolder, privateFolder } from '../claude/private-folder';
import { resolveInside } from './paths';

/** The folder in `.easel` that has the copies. */
const RECOVERY_FOLDER = 'recovery';
const KINDS: readonly RecoveryKind[] = ['scene', 'prefab', 'assets'];
/** How many names of files a question has at most. */
const MAX_NAMES = 5;

/** A copy of unsaved changes that is there when a project opens. */
export interface FoundCopy extends RecoveredDocument {
  /** When it was made, in milliseconds. */
  time: number;
  /** Whether the file of the scene or prefab was changed after that. */
  isFileNewer: boolean;
}

/**
 * Copies of the unsaved changes in the editor, in `.easel/recovery/`. Each is a file with a line of
 * JSON about it, followed by the objects in the format of a scene, or by the files of assets. A new
 * copy is written next to the old one and then takes its place, so there is always a complete one.
 */
export class RecoveryFiles {
  private readonly folder: string;
  /** Copies that are being written. */
  private readonly unfinished = new Map<RecoveryKind, FileHandle>();
  private queue: Promise<void> = Promise.resolve();
  private isClosed = false;

  /** @param root The folder of the project. */
  constructor(private readonly root: string) {
    this.folder = privateFolder(root, RECOVERY_FOLDER);
  }

  /**
   * Reads the copies that are left from last time.
   * @param lastScene The scene that was open last. Any other has to be in the project: someone else
   *   can have made the copy, and saving writes to the path it has.
   */
  async read(lastScene: string | null): Promise<FoundCopy[]> {
    const found = await Promise.all(KINDS.map((kind) => this.readCopy(kind, lastScene)));
    return found.filter((copy) => copy !== null);
  }

  write({ kind, info, text, isLast }: RecoveryPart): Promise<void> {
    return this.inTurn(async () => {
      if (this.isClosed) return;
      if (info) {
        await this.drop(kind);
        createPrivateFolder(this.root, RECOVERY_FOLDER);
        this.unfinished.set(kind, await open(this.temporaryFile(kind), 'w'));
      }
      const file = this.unfinished.get(kind);
      if (!file) return; // it was cleared
      try {
        await file.appendFile(info ? `${this.describe(info)}\n${text}` : text, 'utf8');
        if (!isLast) return;
        await file.sync(); // or it could be empty after the computer crashes
        await this.drop(kind);
        // Not divided from the check, as closing deletes the files.
        if (!this.isClosed) renameSync(this.temporaryFile(kind), this.file(kind));
      } catch (error) {
        await this.drop(kind);
        throw error;
      }
    });
  }

  clear(kind: RecoveryKind): Promise<void> {
    return this.inTurn(async () => {
      await this.drop(kind);
      if (!this.isClosed) this.remove(kind);
    });
  }

  /**
   * Call when the editor closes. Nothing is written anymore.
   * @param isKept Whether the copies stay for the next time. Otherwise they are gone right away, as
   *   the app may be about to quit.
   */
  close(isKept: boolean): void {
    this.isClosed = true;
    if (isKept) return;
    try {
      for (const kind of KINDS) this.remove(kind);
    } catch (error) {
      console.error('Unsaved changes that were discarded could not be deleted', error);
    }
  }

  private inTurn(action: () => Promise<void>): Promise<void> {
    const done = this.queue.then(action);
    this.queue = done.catch(() => undefined);
    return done;
  }

  /** Stops writing a copy. */
  private async drop(kind: RecoveryKind): Promise<void> {
    const file = this.unfinished.get(kind);
    this.unfinished.delete(kind);
    await file?.close();
  }

  private remove(kind: RecoveryKind): void {
    rmSync(this.temporaryFile(kind), { force: true });
    rmSync(this.file(kind), { force: true });
  }

  private file(kind: RecoveryKind): string {
    return join(this.folder, `${kind}.recovery`);
  }

  private temporaryFile(kind: RecoveryKind): string {
    return `${this.file(kind)}.tmp`;
  }

  /** The first line. Paths in the project are relative to it, as it can be moved. */
  private describe({ name, path, prefab, instance }: RecoveryInfo): string {
    const inside = path === null ? null : resolveInside(this.root, path);
    const shown = inside === null ? path : relative(this.root, inside).split(sep).join('/');
    return JSON.stringify({ version: 1, name, path: shown, prefab, instance });
  }

  /** Null if there is none, or if it is damaged. */
  private async readCopy(kind: RecoveryKind, lastScene: string | null): Promise<FoundCopy | null> {
    try {
      const { mtimeMs: time } = await stat(this.file(kind));
      const text = await readFile(this.file(kind), 'utf8');
      const end = text.indexOf('\n');
      const { version, name, path, prefab, instance } = asRecord(JSON.parse(text.slice(0, end)));
      if (version !== 1 || typeof name !== 'string') return null;
      if ((kind === 'prefab') !== (typeof prefab === 'string')) return null;
      const file = typeof path === 'string' ? this.locate(path, lastScene) : null;
      const changed =
        file === null
          ? 0
          : await stat(file).then(
              ({ mtimeMs }) => mtimeMs,
              () => 0,
            );
      return {
        kind,
        name,
        path: file,
        prefab: typeof prefab === 'string' ? prefab : null,
        instance: typeof instance === 'string' ? instance : null,
        contents: text.slice(end + 1),
        time,
        isFileNewer: changed > time,
      };
    } catch {
      return null;
    }
  }

  private locate(path: string, lastScene: string | null): string | null {
    const inside = resolveInside(this.root, path);
    if (inside !== null) return inside;
    return lastScene !== null && resolve(path) === resolve(lastScene) ? path : null;
  }
}

/** The names of assets for a question to the user, given their paths. */
export function nameAssets(paths: readonly string[]): string {
  const names = paths.slice(0, MAX_NAMES).map((path) => basename(path));
  const rest = paths.length - names.length;
  if (rest > 0) names.push(`${rest} more`);
  const last = names.pop() ?? '';
  return names.length > 0 ? `${names.join(', ')} and ${last}` : last;
}

/** What to ask the user about the copies that were found. */
export function describeCopies(copies: readonly FoundCopy[]): { message: string; detail: string } {
  const label = ({ kind, name }: FoundCopy): string =>
    kind === 'assets' ? name : `the ${kind} ${name}`;
  const time = new Date(Math.max(...copies.map((copy) => copy.time))).toLocaleString();
  const newer = copies.filter((copy) => copy.isFileNewer).map(label);
  const were = newer.length > 1 ? 'were' : 'was';
  return {
    message: 'Easel closed before all changes were saved.',
    detail: [
      `It kept the unsaved changes to ${copies.map(label).join(' and ')} from ${time}.`,
      'Restoring them changes no files until you save.',
      ...(newer.length > 0
        ? [`The file of ${newer.join(' and ')} ${were} changed after that, which saving replaces.`]
        : []),
    ].join('\n\n'),
  };
}

export function isRecoveryKind(value: unknown): value is RecoveryKind {
  return KINDS.some((kind) => kind === value);
}

export function isRecoveryPart(value: unknown): value is RecoveryPart {
  const { kind, info, text, isLast } = asRecord(value);
  const isPart = isRecoveryKind(kind) && typeof text === 'string' && typeof isLast === 'boolean';
  if (!isPart || info === null) return isPart;
  const { name, path, prefab, instance } = asRecord(info);
  const isOptional = (text: unknown): boolean => text === null || typeof text === 'string';
  return typeof name === 'string' && [path, prefab, instance].every(isOptional);
}
