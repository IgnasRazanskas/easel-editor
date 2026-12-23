import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  DEFAULT_HISTORY_LIMIT,
  isHistoryLimit,
  type HistoryEntry,
  type HistoryPoint,
  type ProjectHistory as History,
} from '../../shared/claude';
import { isRecord } from '../../shared/records';
import { readJson, writeJson } from '../projects/json-file';
import { createPrivateFolder, privateFolder } from './private-folder';
import { changedFiles, SNAPSHOTS_FOLDER, SnapshotStore } from './snapshots';

const VERSION = 1;
const MAX_TEXT = 300;
/** How many of the changed files are named. */
const MAX_PATHS = 50;

export interface WentBack {
  /** What was gone back to. */
  entry: HistoryEntry;
  /** The files that could not be changed, with why. */
  problems: string[];
}

/** The versions of a project from before and after each message to Claude. */
export class ProjectHistory {
  private readonly file: string;
  private readonly store: SnapshotStore;
  /** The latest last. Null until it was read. */
  private saved: { limit: number; entries: HistoryEntry[] } | null = null;
  private current: string | null = null;
  private last: Promise<unknown> = Promise.resolve();

  /**
   * @param inTurn Runs something while nothing else reads or writes the files of the project.
   */
  constructor(
    private readonly root: string,
    private readonly inTurn: <T>(action: () => Promise<T>) => Promise<T>,
  ) {
    this.file = join(privateFolder(root, SNAPSHOTS_FOLDER), 'history.json');
    this.store = new SnapshotStore(root);
  }

  /**
   * Keeps the version from before a message. Call before Claude gets it.
   * @returns False if there is nothing to keep.
   */
  begin(message: NonNullable<HistoryEntry['message']>): Promise<boolean> {
    return this.next(async () => {
      const { limit, entries } = this.state;
      if (limit === 0 || entries.some((entry) => entry.message?.item === message.item)) {
        return false;
      }
      const { id } = await this.inTurn(() => this.store.take());
      const text = message.text.slice(0, MAX_TEXT);
      this.add({ message: { ...message, text }, before: id });
      this.current = id;
      await this.dropOldest();
      return true;
    });
  }

  /**
   * Keeps the version from after a message.
   * @param ready Resolves when the editor has written what it still has to.
   * @returns False if there is nothing to keep.
   */
  finish(item: string, ready: Promise<unknown>): Promise<boolean> {
    return this.next(async () => {
      const { entries } = this.state;
      const entry = entries.find(({ message }) => message?.item === item);
      if (!entry) return false;
      // Claude can go on by itself, but what others did since does not belong to this message.
      if (entry.after !== null && entry !== entries.at(-1)) return false;
      await ready;
      const { id, snapshot } = await this.inTurn(() => this.store.take());
      const paths = changedFiles(await this.store.read(entry.before), snapshot);
      entry.after = id;
      entry.changed = { count: paths.length, paths: paths.slice(0, MAX_PATHS) };
      this.current = id;
      this.save();
      return true;
    });
  }

  /** The history, once it is known which version the project is now. */
  read(): Promise<History> {
    return this.next(async () => {
      if (this.state.entries.length > 0) {
        this.current = (await this.inTurn(() => this.store.take(false))).id;
      }
      return this.describe();
    });
  }

  /** The history as it was found last. */
  async describe(): Promise<History> {
    const { limit, entries } = this.state;
    const copies = structuredClone(entries).reverse();
    return { limit, entries: copies, size: await this.store.size(), current: this.current };
  }

  /** Makes the files of the project those of a version. The version of now is kept first. */
  goBack({ entry: id, side }: HistoryPoint): Promise<WentBack> {
    return this.next(() =>
      this.inTurn(async () => {
        const { entries } = this.state;
        const entry = entries.find((other) => other.id === id);
        const version = entry?.[side];
        if (!entry || !version) throw new Error('This version is no longer in the history.');
        const now = await this.store.take();
        if (!entries.some(({ before, after }) => before === now.id || after === now.id)) {
          this.add({ message: null, before: now.id });
        }
        const problems = await this.store.restore(version, now.snapshot);
        this.current = (await this.store.take(false)).id;
        await this.dropOldest();
        return { entry, problems };
      }),
    );
  }

  /** Changes how many messages are kept. Older ones are deleted with the next message. */
  setLimit(limit: number): Promise<void> {
    return this.next(() => {
      this.state.limit = limit;
      this.save();
      return Promise.resolve();
    });
  }

  clear(): Promise<void> {
    return this.next(async () => {
      this.state.entries = [];
      this.save();
      this.current = null;
      await this.store.clear();
    });
  }

  private get state(): NonNullable<typeof this.saved> {
    if (this.saved) return this.saved;
    const data = readJson(this.file);
    const { version, limit, entries } = isRecord(data) ? data : {};
    const isKnown = version === VERSION && Array.isArray(entries);
    this.saved = {
      limit: isHistoryLimit(limit) ? limit : DEFAULT_HISTORY_LIMIT,
      entries: isKnown ? entries.flatMap((entry) => readEntry(entry) ?? []) : [],
    };
    return this.saved;
  }

  private add(entry: Pick<HistoryEntry, 'message' | 'before'>): void {
    this.state.entries.push({
      id: randomUUID(),
      time: Date.now(),
      ...entry,
      after: null,
      changed: null,
    });
    this.save();
  }

  private save(): void {
    createPrivateFolder(this.root, SNAPSHOTS_FOLDER);
    writeJson(this.file, { version: VERSION, ...this.state });
  }

  private async dropOldest(): Promise<void> {
    const { limit, entries } = this.state;
    if (limit === 0 || entries.length <= limit) return;
    entries.splice(0, entries.length - limit);
    this.save();
    await this.store.prune(
      entries.flatMap(({ before, after }) => (after ? [before, after] : before)),
    );
  }

  /** One at a time, since they use the same files. */
  private next<T>(action: () => Promise<T>): Promise<T> {
    const result = this.last.then(action);
    this.last = result.catch(() => undefined);
    return result;
  }
}

function readEntry(value: unknown): HistoryEntry | null {
  if (!isRecord(value)) return null;
  const { id, time, message, before, after, changed } = value;
  if (typeof id !== 'string' || typeof time !== 'number' || typeof before !== 'string') return null;
  const isSaid =
    isRecord(message) &&
    [message.chat, message.item, message.text].every((part) => typeof part === 'string');
  const isCounted =
    isRecord(changed) && typeof changed.count === 'number' && Array.isArray(changed.paths);
  return {
    id,
    time,
    message: isSaid ? (message as unknown as HistoryEntry['message']) : null,
    before,
    after: typeof after === 'string' ? after : null,
    changed: isCounted ? (changed as unknown as HistoryEntry['changed']) : null,
  };
}
