import type { ProjectFile } from '../../../shared/project';
import { Emitter } from './events';
import type { History } from './history';
import { valuesEqual } from './values';

/** How one kind of file is read and written. */
export interface DocumentFormat<T> {
  isPath(path: string): boolean;
  /** Throws an error for the user if the file is not valid. */
  parse(text: string): T;
  toJson(data: T): string;
  /** Why a file cannot be changed, as a message for the user. Null if it can. */
  readOnlyReason?(path: string): string | null;
}

/** A file of the project that is edited in the editor. It stays the same when it is moved. */
export interface AssetDocument<T> {
  /** Below `public`. */
  path: string;
  /** Never changed itself, only replaced. */
  data: T;
}

export interface DocumentStoreEvents<T> {
  /** The paths of documents that were added, changed or removed, in the editor or on disk. */
  changed: readonly string[];
  /** A document was changed in the editor, so its file has to be written. */
  edited: Readonly<AssetDocument<T>>;
  /** A document was not changed, because its file cannot be. The payload is why. */
  refused: string;
}

/** All files of one kind that the editor can edit, such as the materials of the project. */
export class DocumentStore<T extends object> {
  readonly events = new Emitter<DocumentStoreEvents<T>>();
  private byPath = new Map<string, AssetDocument<T>>();

  constructor(private readonly format: DocumentFormat<T>) {}

  /** Undefined if there is no such file, or if it is not valid. */
  get(path: string | null): Readonly<T> | undefined {
    return path === null ? undefined : this.byPath.get(path)?.data;
  }

  /** The paths of all documents, sorted. */
  get paths(): string[] {
    return [...this.byPath.keys()].sort((a, b) => a.localeCompare(b));
  }

  /** Takes over the files found in the project's folder. Returns what is wrong with them. */
  load(files: readonly ProjectFile[]): string[] {
    const problems: string[] = [];
    const next = new Map<string, AssetDocument<T>>();
    const changed = new Set(this.byPath.keys());
    for (const { path, contents } of files) {
      if (!this.format.isPath(path)) continue;
      const known = this.byPath.get(path);
      try {
        const data = this.format.parse(contents);
        const isSame = known !== undefined && valuesEqual(known.data, data);
        next.set(path, known ?? { path, data });
        if (isSame) changed.delete(path);
        else changed.add(path);
        if (known && !isSame) known.data = data;
      } catch (error) {
        problems.push(`${path}: ${(error as Error).message}`);
      }
    }
    this.byPath = next;
    if (changed.size > 0) this.events.emit('changed', [...changed]);
    return problems;
  }

  /** Follows files that were moved, by their old path. Call it before loading them again. */
  move(moved: ReadonlyMap<string, string>): void {
    for (const document of this.byPath.values()) {
      document.path = moved.get(document.path) ?? document.path;
    }
    this.byPath = new Map([...this.byPath.values()].map((document) => [document.path, document]));
  }

  /** Changes a document, as part of the current undo step. Its file is written by itself. */
  change(path: string, change: Partial<T>, history: History): void {
    const document = this.byPath.get(path);
    if (!document) return;
    const before = document.data;
    const after = { ...before, ...change };
    if (valuesEqual(before, after)) return;
    const reason = this.format.readOnlyReason?.(path) ?? null;
    if (reason !== null) {
      this.events.emit('refused', reason);
      this.events.emit('changed', [path]); // so that fields show what it has
      return;
    }
    this.set(document, after);
    history.recordExternal(
      () => this.set(document, before),
      () => this.set(document, after),
    );
  }

  /** What is in the file of a document. */
  contentsOf({ data }: Readonly<AssetDocument<T>>): string {
    return this.format.toJson(data);
  }

  private set(document: AssetDocument<T>, data: T): void {
    // It may have been deleted since, and undoing an edit must not bring it back.
    if (this.byPath.get(document.path) !== document) return;
    document.data = data;
    this.events.emit('changed', [document.path]);
    this.events.emit('edited', document);
  }
}
