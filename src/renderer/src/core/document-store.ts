import type { ProjectFile } from '../../../shared/project';
import { mapTexts } from '../../../shared/scripts';
import { Emitter } from './events';
import type { History } from './history';
import { keepUnsaved, type UnsavedChanges, type UnsavedFile } from './unsaved';
import { valuesEqual } from './values';

/** How one kind of file is read and written. */
export interface DocumentFormat<T> {
  isPath(path: string): boolean;
  /** Throws an error for the user if the file is not valid. */
  parse(text: string): T;
  toJson(data: T): string;
  /** Why a file cannot be changed, as a message for the user. Null if it can. */
  readOnlyReason?(path: string): string | null;
  /**
   * Whether changes that are not saved can be joined with those that something else makes to other
   * fields of the file. Otherwise they win over the whole file.
   */
  joins?: boolean;
  /** Gives each path of an asset in it to `follow`. By default, that is every text. */
  mapPaths?(data: T, follow: (path: string) => string): T;
}

/** A file of the project that is edited in the editor. It stays the same when it is moved. */
export interface AssetDocument<T> {
  /** Below `public`. */
  path: string;
  /** Never changed itself, only replaced. */
  data: T;
  /** What its file has. The same object as `data` if there is nothing to save. */
  saved: T;
}

export interface DocumentStoreEvents<T> {
  /** The paths of documents that were added, changed or removed, in the editor or on disk. */
  changed: readonly string[];
  /** A document was changed in the editor. Its file stays as it is until the user saves. */
  edited: Readonly<AssetDocument<T>>;
  /** A document was not changed, because its file cannot be. The payload is why. */
  refused: string;
  /** Files were moved. The payload has their new paths by the old ones. */
  moved: ReadonlyMap<string, string>;
}

/** All files of one kind that the editor can edit, such as the materials of the project. */
export class DocumentStore<T extends object> implements UnsavedChanges {
  readonly events = new Emitter<DocumentStoreEvents<T>>();
  protected byPath = new Map<string, AssetDocument<T>>();

  constructor(protected readonly format: DocumentFormat<T>) {}

  /** Undefined if there is no such file, or if it is not valid. */
  get(path: string | null): Readonly<T> | undefined {
    return path === null ? undefined : this.byPath.get(path)?.data;
  }

  /** The paths of all documents, sorted. */
  get paths(): string[] {
    return [...this.byPath.keys()].sort((a, b) => a.localeCompare(b));
  }

  /**
   * Takes over the files found in the project's folder. Changes that are not saved stay. Returns what
   * is wrong with the files.
   */
  load(files: readonly ProjectFile[]): string[] {
    const problems: string[] = [];
    const next = new Map<string, AssetDocument<T>>();
    const changed = new Set(this.byPath.keys());
    for (const { path, contents } of files) {
      if (!this.format.isPath(path)) continue;
      const known = this.byPath.get(path);
      try {
        const file = this.format.parse(contents);
        const before = known?.data;
        const document = known ?? { path, data: file, saved: file };
        this.takeFile(document, file);
        next.set(path, document);
        if (before !== undefined && valuesEqual(before, document.data)) changed.delete(path);
        else changed.add(path);
      } catch (error) {
        problems.push(`${path}: ${(error as Error).message}`);
        if (!known || known.data === known.saved) continue;
        next.set(path, known); // saving it repairs the file
        changed.delete(path);
      }
    }
    this.byPath = next;
    if (changed.size > 0) this.events.emit('changed', [...changed]);
    return problems;
  }

  /** Brings a document up to date with its file, under the changes that are not saved. */
  private takeFile(document: AssetDocument<T>, file: T): void {
    const { data, saved } = document;
    let next = file;
    if (data !== saved) next = this.format.joins ? keepUnsaved(saved, data, file) : data;
    // It stays the same object if nothing changed.
    document.saved = valuesEqual(saved, file) ? saved : file;
    document.data = valuesEqual(next, document.saved) ? document.saved : next;
  }

  /** Follows files that were moved, by their old path. Call it before loading them again. */
  move(moved: ReadonlyMap<string, string>): void {
    const { format } = this;
    const map = (data: T, follow: (path: string) => string): T =>
      format.mapPaths?.(data, follow) ?? mapTexts(data, follow);
    const follow = (path: string): string => moved.get(path) ?? path;
    for (const document of this.byPath.values()) {
      document.path = follow(document.path);
      // The files on disk were updated already, but not what is only here.
      if (document.data === document.saved) continue;
      document.data = map(document.data, follow);
      document.saved = map(document.saved, follow);
    }
    this.byPath = new Map([...this.byPath.values()].map((document) => [document.path, document]));
    this.events.emit('moved', moved);
  }

  /** Changes a document, as part of the current undo step. Its file is written when the user saves. */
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
    this.replace(document, after, history);
  }

  // --- Changes that are not saved ----------------------------------------------------------

  get unsaved(): string[] {
    return this.unsavedDocuments().map(({ path }) => path);
  }

  unsavedFiles(only?: ReadonlySet<string>): UnsavedFile[] {
    return this.unsavedDocuments(only).map((document) => {
      const { path, data } = document;
      const markSaved = (): void => {
        document.saved = data;
        if (valuesEqual(document.data, data)) document.data = data;
      };
      return { path, contents: this.format.toJson(data), markSaved };
    });
  }

  revert(only: ReadonlySet<string>, history: History): void {
    for (const document of this.unsavedDocuments(only)) {
      this.replace(document, document.saved, history);
    }
  }

  restore({ path, contents }: ProjectFile): boolean {
    const document = this.byPath.get(path);
    if (document) this.set(document, this.format.parse(contents));
    return document !== undefined;
  }

  private unsavedDocuments(only?: ReadonlySet<string>): AssetDocument<T>[] {
    return [...this.byPath.values()].filter(
      ({ path, data, saved }) => data !== saved && (only?.has(path) ?? true),
    );
  }

  /** @internal How documents are read by a {@link DraftStore}. Those of packages can be changed too. */
  draftFormat(): DocumentFormat<T> {
    return { ...this.format, readOnlyReason: () => null };
  }

  private replace(document: AssetDocument<T>, after: T, history: History): void {
    const before = document.data;
    this.set(document, after);
    history.recordExternal(
      () => this.set(document, before),
      () => this.set(document, after),
    );
  }

  private set(document: AssetDocument<T>, data: T): void {
    // It may have been deleted since, and undoing an edit must not bring it back.
    if (this.byPath.get(document.path) !== document) return;
    // Undoing everything since the last save leaves nothing to save.
    document.data = valuesEqual(data, document.saved) ? document.saved : data;
    this.events.emit('changed', [document.path]);
    this.events.emit('edited', document);
  }
}

/**
 * The same documents, for a game that runs in the editor: what is changed here is not written to any
 * file. It follows what happens to the files, apart from documents that were changed here.
 */
export class DraftStore<T extends object> extends DocumentStore<T> {
  /** What the documents were when they were taken over. */
  private taken = new Map<string, T>();

  constructor(private readonly base: DocumentStore<T>) {
    super(base.draftFormat());
    this.follow(base.paths);
    base.events.on('changed', (paths) => this.follow(paths));
    base.events.on('moved', (moved) => {
      this.taken = new Map([...this.taken].map(([path, data]) => [moved.get(path) ?? path, data]));
      this.move(moved);
    });
  }

  /** Takes back what was changed here. */
  reset(): void {
    const edited = this.paths.filter((path) => this.isEdited(path));
    this.taken = new Map();
    for (const path of edited) this.byPath.delete(path);
    this.follow([...new Set([...edited, ...this.base.paths])]);
  }

  private isEdited(path: string): boolean {
    return this.byPath.get(path)?.data !== this.taken.get(path);
  }

  private follow(paths: readonly string[]): void {
    const changed = paths.filter((path) => {
      const data = this.base.get(path);
      const document = this.byPath.get(path);
      if (document && this.isEdited(path)) return false;
      if (document?.data === data) return false;
      if (!data) this.byPath.delete(path);
      else if (document) document.data = document.saved = data;
      else this.byPath.set(path, { path, data, saved: data });
      if (data) this.taken.set(path, data);
      else this.taken.delete(path);
      return true;
    });
    if (changed.length > 0) this.events.emit('changed', changed);
  }
}
