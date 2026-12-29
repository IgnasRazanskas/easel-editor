import type { ProjectFile } from '../../../shared/project';
import { moveKeys } from '../../../shared/records';
import { Emitter } from './events';
import type { History } from './history';
import { valuesEqual } from './values';

/** What a file has to become to save changes. Its path is below `public`. */
export interface UnsavedFile extends ProjectFile {
  /** Call it once the file has these contents. What was changed in the meantime stays unsaved. */
  markSaved(): void;
}

/** Changes of files that wait until the user saves them. */
export interface UnsavedChanges {
  /** The assets that were changed, as paths below `public`. */
  readonly unsaved: string[];
  /** @param only The assets to save. All by default. */
  unsavedFiles(only?: ReadonlySet<string>): UnsavedFile[];
  /** Goes back to what is saved, as part of the current undo step. */
  revert(only: ReadonlySet<string>, history: History): void;
  /**
   * Takes over the contents of a file from before Easel closed, as changes that are not saved.
   * @returns Whether the file is one of these.
   */
  restore(file: ProjectFile): boolean;
}

/**
 * Brings changes that are not saved to a file that something else changed.
 * @param saved What the file had when they were made.
 * @returns What the file has now, apart from the fields that `mine` changed.
 */
export function keepUnsaved<T extends object>(saved: T, mine: T, file: T): T {
  const before = saved as Record<string, unknown>;
  const after = mine as Record<string, unknown>;
  const result = { ...file } as Record<string, unknown>;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (valuesEqual(before[key], after[key])) continue;
    if (Object.hasOwn(after, key)) result[key] = after[key];
    else delete result[key];
  }
  return result as T;
}

export interface AssetRecordsEvents {
  /** What the assets have changed, in the editor or on disk. */
  changed: void;
  /** It was changed in the editor. */
  edited: void;
}

/** One file that has something for each asset by its path, such as the tags of all assets. */
export class AssetRecords<T> implements UnsavedChanges {
  readonly events = new Emitter<AssetRecordsEvents>();
  private _value: Readonly<Record<string, T>> = {};
  private saved: Readonly<Record<string, T>> = {};

  /** @param path The file, below `public`. */
  constructor(
    private readonly path: string,
    private readonly format: {
      parse(text: string): Record<string, T>;
      toJson(value: Readonly<Record<string, T>>): string;
      /** For what names other assets. Without it, only the paths of the assets themselves change. */
      move?(
        value: Readonly<Record<string, T>>,
        moved: ReadonlyMap<string, string>,
      ): Record<string, T>;
    },
  ) {}

  get value(): Readonly<Record<string, T>> {
    return this._value;
  }

  get unsaved(): string[] {
    if (this._value === this.saved) return [];
    const paths = new Set([...Object.keys(this.saved), ...Object.keys(this._value)]);
    return [...paths].filter((path) => !valuesEqual(this.saved[path], this._value[path]));
  }

  /**
   * Changes what some assets have, as part of the current undo step.
   * @param next Where they have it. Those that are not in there get nothing.
   */
  change(paths: readonly string[], next: Readonly<Record<string, T>>, history: History): void {
    const before = this._value;
    if (paths.every((path) => valuesEqual(before[path], next[path]))) return;
    // Only these assets, so that undoing it leaves alone what else happened since.
    const take = (from: Readonly<Record<string, T>>): void => {
      this.set(pick(this._value, from, paths));
      this.events.emit('edited', undefined);
    };
    take(next);
    history.recordExternal(
      () => take(before),
      () => take(next),
    );
  }

  revert(only: ReadonlySet<string>, history: History): void {
    const paths = this.unsaved.filter((path) => only.has(path));
    if (paths.length > 0) this.change(paths, this.saved, history);
  }

  /**
   * Takes over what the file has now, under the changes that are not saved.
   * @param isGone Tells which assets were deleted, whose changes go with them.
   */
  load(file: Readonly<Record<string, T>>, isGone: (path: string) => boolean = () => false): void {
    const gone = this.unsaved.filter(isGone);
    const mine = pick(this._value, this.saved, gone);
    const next = keepUnsaved(this.saved, mine, file);
    this.saved = file;
    this.set(next);
  }

  /** Takes over what was just written to the file, instead of changes that are not saved. */
  replace(file: Readonly<Record<string, T>>): void {
    this.saved = file;
    this.set(file);
  }

  /** Follows assets that were moved, by their old path. Call it before loading the file again. */
  move(moved: ReadonlyMap<string, string>): void {
    const move = (record: Readonly<Record<string, T>>): Record<string, T> =>
      this.format.move?.(record, moved) ?? moveKeys(record, moved);
    const isSaved = this._value === this.saved;
    this.saved = move(this.saved);
    this._value = isSaved ? this.saved : move(this._value);
  }

  unsavedFiles(only?: ReadonlySet<string>): UnsavedFile[] {
    const paths = this.unsaved.filter((path) => only?.has(path) ?? true);
    if (paths.length === 0) return [];
    const next = pick(this.saved, this._value, paths);
    const markSaved = (): void => {
      this.saved = next;
      this.set(this._value);
    };
    return [{ path: this.path, contents: this.format.toJson(next), markSaved }];
  }

  restore({ path, contents }: ProjectFile): boolean {
    if (path !== this.path) return false;
    this.set(this.format.parse(contents));
    this.events.emit('edited', undefined);
    return true;
  }

  private set(value: Readonly<Record<string, T>>): void {
    const isChanged = !valuesEqual(value, this._value);
    // The same object says without comparing that everything is saved.
    this._value = valuesEqual(value, this.saved) ? this.saved : value;
    if (isChanged) this.events.emit('changed', undefined);
  }
}

/** One record, with what another one has for some of the assets. */
function pick<T>(
  record: Readonly<Record<string, T>>,
  from: Readonly<Record<string, T>>,
  paths: readonly string[],
): Record<string, T> {
  const result = { ...record };
  for (const path of paths) {
    const value = from[path];
    if (value === undefined) delete result[path];
    else result[path] = value;
  }
  return result;
}
