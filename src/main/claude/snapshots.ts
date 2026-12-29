import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { asRecord } from '../../shared/records';
import { move } from '../build/move';
import { readJson, writeJson } from '../projects/json-file';
import { MODELS_FOLDER } from '../projects/model-records';
import { resolveInside } from '../projects/paths';
import { isSkipped, listFiles } from '../projects/scanner';
import { PROJECT_SETTINGS_FILE, SETTINGS_FOLDER } from '../projects/settings';
import { createPrivateFolder, privateFolder } from './private-folder';

/** The folder in `.easel` that has the versions, and the list of them. */
export const SNAPSHOTS_FOLDER = 'snapshots';
/** Larger files are not kept. Going back leaves them as they are. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** The files of a project at some moment. Paths are relative to it, with forward slashes. */
export interface Snapshot {
  /** The hash of the contents of each file. */
  files: Map<string, string>;
  folders: string[];
  /** Files and folders that were there but are not kept: too large, a build, or not readable. */
  left: string[];
}

export interface TakenSnapshot {
  /** The same for the same files. */
  id: string;
  snapshot: Snapshot;
}

/** Contents by their hash, with the name of the file that has them. */
type Contents = Map<string, string>;

/** What `.easel` has that belongs to the project, and not to one user. */
const SHARED_FILES = [
  PROJECT_SETTINGS_FILE,
  `${SETTINGS_FOLDER}/packages.json`,
  `${SETTINGS_FOLDER}/refresh-prefabs.mjs`,
];
/** How many files are read or written at once. */
const WORKERS = 8;
/** A file that changed this recently could change again without its time showing that. */
const RECENT_MS = 2000;
const CONTENTS_FILE = /^([\da-f]{64})(?:\.gz)?$/;

const pack = promisify(gzip);
const unpack = promisify(gunzip);

/**
 * Versions of a project, in `.easel/snapshots/`. Like in Git, contents are kept by their hash, so
 * a version only takes the space of the files that no other version has.
 */
export class SnapshotStore {
  private readonly folder: string;
  private readonly contentsFolder: string;
  private readonly stampsFile: string;
  /** The hashes of files that did not change since they were read last. */
  private stamps: Map<string, { stamp: string; hash: string }> | null = null;

  constructor(private readonly root: string) {
    this.folder = privateFolder(root, SNAPSHOTS_FOLDER);
    this.contentsFolder = join(this.folder, 'contents');
    this.stampsFile = join(this.folder, 'stamps.json');
  }

  /**
   * Finds out which version the project is now, and keeps it. Only files that changed are read.
   * @param isKept False only finds it out.
   */
  async take(isKept = true): Promise<TakenSnapshot> {
    if (isKept) {
      createPrivateFolder(this.root, SNAPSHOTS_FOLDER);
      if (!existsSync(this.contentsFolder)) mkdirSync(this.contentsFolder);
    }
    const start = Date.now();
    const known = this.readStamps();
    const contents = await this.listContents();
    const { files: listed, folders, skipped } = await listFiles(this.root);
    // They have to match the files that the models were split into.
    const models = await readdir(join(this.root, MODELS_FOLDER)).catch(() => []);
    const records = models.map((name) => `${MODELS_FOLDER}/${name}`).filter(isModelRecord);
    const files = [...listed, ...SHARED_FILES, ...records.sort()];
    const hashes = new Map<string, string>();
    const stamps: typeof known = new Map();
    const left = [...skipped];
    await inParallel(files, async (path) => {
      const full = join(this.root, path);
      let stamp: string;
      let isRecent: boolean;
      let data: Buffer;
      try {
        const { size, mtimeMs, ctimeMs } = await stat(full);
        if (size > MAX_FILE_BYTES) {
          left.push(path);
          return;
        }
        stamp = `${size}:${mtimeMs}:${ctimeMs}`;
        isRecent = mtimeMs > start - RECENT_MS;
        const last = known.get(path);
        if (last?.stamp === stamp && (contents.has(last.hash) || !isKept)) {
          hashes.set(path, last.hash);
          stamps.set(path, last);
          return;
        }
        data = await readFile(full);
      } catch (error) {
        // One that is gone by now is not a part of this version. One that is locked still is.
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') left.push(path);
        return;
      }
      const hash = isKept ? await this.keep(data, contents) : hashOf(data);
      hashes.set(path, hash);
      if (!isRecent) stamps.set(path, { stamp, hash });
    });
    this.stamps = stamps;
    const snapshot: Snapshot = {
      files: new Map(
        files.flatMap((path) => (hashes.has(path) ? [[path, hashes.get(path)!]] : [])),
      ),
      folders,
      left: left.sort(),
    };
    const data = Buffer.from(JSON.stringify({ ...snapshot, files: [...snapshot.files] }));
    if (!isKept) return { id: hashOf(data), snapshot };
    writeJson(
      this.stampsFile,
      [...stamps].map(([path, { stamp, hash }]) => [path, stamp, hash]),
    );
    return { id: await this.keep(data, contents), snapshot };
  }

  /** Reads a version. Rejects with a message for the user if it is not there anymore. */
  async read(id: string): Promise<Snapshot> {
    const data = await this.load(id, await this.listContents());
    const { files, folders, left } = asRecord(JSON.parse(data.toString('utf8')));
    const paths = (value: unknown): string[] =>
      (Array.isArray(value) ? value : []).filter((path) => typeof path === 'string');
    return {
      files: new Map((Array.isArray(files) ? files : []) as [string, string][]),
      folders: paths(folders),
      left: paths(left),
    };
  }

  /**
   * Makes the files of the project those of a version.
   * @param now The project as it is, which has to be kept: only files in it are replaced or deleted.
   * @returns The files that could not be changed, with why.
   */
  async restore(id: string, now: Snapshot): Promise<string[]> {
    const target = await this.read(id);
    const contents = await this.listContents();
    const changed = [...target.files].filter(([path, hash]) => now.files.get(path) !== hash);
    const added = [...now.files.keys()].filter(
      (path) => !target.files.has(path) && !isLeft(target, path),
    );
    // Before anything is touched.
    if (changed.some(([, hash]) => !contents.has(hash))) {
      throw new Error('Some files of this version are missing, so nothing was changed.');
    }
    const places = new Map<string, string>();
    for (const path of [...changed.map(([path]) => path), ...added, ...target.folders]) {
      places.set(path, this.placeOf(path));
    }

    const problems: string[] = [];
    const attempt = async (path: string, action: () => Promise<unknown>): Promise<void> => {
      try {
        await action();
      } catch (error) {
        problems.push(`${path}: ${reasonOf(error)}`);
      }
    };
    // Deleting is first: the name of a file can be that of a folder, or differ only in its case.
    await inParallel(added, (path) => attempt(path, () => rm(places.get(path)!)));
    const folders = new Set(target.folders);
    // The innermost first. Those that still have something in them stay.
    for (const path of now.folders.filter((path) => !folders.has(path)).reverse()) {
      await rmdir(join(this.root, path)).catch(() => undefined);
    }
    for (const path of target.folders) {
      await attempt(path, () => mkdir(places.get(path)!, { recursive: true }));
    }
    await inParallel(changed, ([path, hash]) =>
      attempt(path, async () => {
        const place = places.get(path)!;
        await mkdir(dirname(place), { recursive: true });
        // One that is there but not in the version of now could not be brought back.
        const flag = now.files.has(path) ? 'w' : 'wx';
        await writeFile(place, await this.load(hash, contents), { flag });
      }),
    );
    return problems.sort();
  }

  /** Deletes all contents that these versions do not need. */
  async prune(ids: Iterable<string>): Promise<void> {
    const needed = new Set<string>();
    for (const id of new Set(ids)) {
      needed.add(id);
      const snapshot = await this.read(id).catch(() => null);
      for (const hash of snapshot?.files.values() ?? []) needed.add(hash);
    }
    const names = await readdir(this.contentsFolder).catch(() => []);
    const unused = names.filter((name) => !needed.has(CONTENTS_FILE.exec(name)?.[1] ?? ''));
    await inParallel(unused, (name) => rm(join(this.contentsFolder, name), { force: true }));
  }

  /** Deletes everything. */
  async clear(): Promise<void> {
    this.stamps = new Map();
    await rm(this.stampsFile, { force: true });
    await rm(this.contentsFolder, { recursive: true, force: true });
  }

  /** How much space it takes, in bytes. */
  async size(): Promise<number> {
    let size = 0;
    await inParallel([...(await this.listContents()).values()], async (name) => {
      const file = await stat(join(this.contentsFolder, name)).catch(() => null);
      size += file?.size ?? 0;
    });
    return size;
  }

  private async keep(data: Buffer, contents: Contents): Promise<string> {
    const hash = hashOf(data);
    if (contents.has(hash)) return hash;
    // Images, sounds and the like are compressed already.
    const isText = !data.subarray(0, 8000).includes(0);
    const name = isText ? `${hash}.gz` : hash;
    // A crash must not leave half of it behind.
    const temporary = join(this.contentsFolder, `${randomUUID()}.tmp`);
    await writeFile(temporary, isText ? await pack(data) : data);
    await move(temporary, join(this.contentsFolder, name));
    contents.set(hash, name);
    return hash;
  }

  private async load(hash: string, contents: Contents): Promise<Buffer> {
    const name = contents.get(hash);
    if (!name) throw new Error('This version is not there anymore.');
    const data = await readFile(join(this.contentsFolder, name));
    const unpacked = name.endsWith('.gz') ? await unpack(data) : data;
    if (hashOf(unpacked) !== hash) throw new Error('What was kept of it is damaged.');
    return unpacked;
  }

  private async listContents(): Promise<Contents> {
    const names = await readdir(this.contentsFolder).catch(() => []);
    return new Map(
      names.flatMap((name) => {
        const hash = CONTENTS_FILE.exec(name)?.[1];
        return hash ? [[hash, name] as const] : [];
      }),
    );
  }

  private readStamps(): NonNullable<typeof this.stamps> {
    if (this.stamps) return this.stamps;
    const saved = readJson(this.stampsFile);
    const entries = Array.isArray(saved) ? (saved as [string, string, string][]) : [];
    return new Map(entries.map(([path, stamp, hash]) => [path, { stamp, hash }]));
  }

  /** Where a file or folder is. The versions could come with a project from someone else. */
  private placeOf(path: string): string {
    const names = path.split('/');
    const isHidden = names.slice(0, -1).some((name, i) => {
      return isSkipped(names.slice(0, i + 1).join('/'), name);
    });
    const place = resolveInside(this.root, path);
    const isAllowed = !isHidden || SHARED_FILES.includes(path) || isModelRecord(path);
    if (place === null || !isAllowed || path.includes('\\')) {
      throw new Error(`${path} is not a file of this project, so nothing was changed.`);
    }
    return place;
  }
}

/** The files that differ between two versions, of those that both could keep. */
export function changedFiles(before: Snapshot, after: Snapshot): string[] {
  const paths = new Set([...before.files.keys(), ...after.files.keys()]);
  return [...paths]
    .filter((path) => before.files.get(path) !== after.files.get(path))
    .filter((path) => !isLeft(before, path) && !isLeft(after, path))
    .sort();
}

/** Whether a file was there without being kept, itself or with the folder it is in. */
function isLeft({ left }: Snapshot, path: string): boolean {
  return left.some((entry) => path === entry || path.startsWith(`${entry}/`));
}

/** Whether a path is that of what a model was split into. */
function isModelRecord(path: string): boolean {
  const name = path.slice(MODELS_FOLDER.length + 1);
  return path.startsWith(`${MODELS_FOLDER}/`) && /^[\w-]+\.json$/.test(name);
}

function hashOf(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function reasonOf(error: unknown): string {
  const { code, message } = error as NodeJS.ErrnoException;
  if (code === 'EEXIST') return 'It is there already, and too large or not readable to be kept.';
  if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
    return 'It is protected, or another program uses it.';
  }
  return message;
}

/** Does something with each of the entries, a few at a time. */
async function inParallel<T>(
  entries: readonly T[],
  action: (entry: T) => Promise<unknown>,
): Promise<void> {
  let next = 0;
  const work = async (): Promise<void> => {
    while (next < entries.length) await action(entries[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(WORKERS, entries.length) }, work));
}
