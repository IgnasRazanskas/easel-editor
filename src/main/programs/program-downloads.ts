// Files that packages need and that are too large for their repositories, such as finished programs.
// They are kept for all projects, and only if they are exactly what the package expects.
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, stat, utimes } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import type { ProgramFile, ProgramFiles } from '../../shared/program-files';

/** How long files are kept that nobody asked for, such as those of an earlier version. */
const KEPT_MS = 60 * 24 * 60 * 60 * 1000;

export interface DownloadOptions {
  signal: AbortSignal;
  /** Called with how much is there, from 0 to 1. Never if nothing has to be downloaded. */
  onProgress: (part: number) => void;
}

export class ProgramDownloads {
  /** The last download of each folder, so that nobody downloads the same twice at once. */
  private readonly turns = new Map<string, Promise<unknown>>();

  /**
   * @param folder Where to keep the files.
   * @param request How to ask for a page, like `fetch`.
   */
  constructor(
    private readonly folder: string,
    private readonly request: (url: string, init: RequestInit) => Promise<Response>,
  ) {}

  /** The folder with everything that was downloaded for a package. */
  folderOf(packageName: string): string {
    return join(this.folder, packageName);
  }

  /**
   * Downloads files, unless they are there.
   * @returns The folder that has all of them. Rejects with a message for the user.
   */
  async get(packageName: string, files: ProgramFiles, options: DownloadOptions): Promise<string> {
    const wanted = Object.entries(files).map(([name, { sha256 }]) => `${name}:${sha256}`);
    const key = createHash('sha256').update(wanted.sort().join('\n')).digest('hex').slice(0, 16);
    const folder = join(this.folderOf(packageName), key);
    const before = this.turns.get(folder) ?? Promise.resolve();
    const done = before.then(() => this.download(folder, files, options));
    this.turns.set(
      folder,
      done.catch(() => undefined),
    );
    return done;
  }

  private async download(
    folder: string,
    files: ProgramFiles,
    { signal, onProgress }: DownloadOptions,
  ): Promise<string> {
    signal.throwIfAborted();
    if (await isComplete(folder, files)) {
      const now = new Date();
      // Another Easel may use it. Then it is known to be in use anyway.
      await utimes(folder, now, now).catch(() => undefined);
      return folder;
    }
    const fresh = `${folder}.${randomUUID().slice(0, 8)}`;
    await mkdir(fresh, { recursive: true });
    try {
      const all = Object.values(files).reduce((sum, { size }) => sum + size, 0);
      let there = 0;
      onProgress(0);
      for (const [name, file] of Object.entries(files)) {
        await this.save(name, file, join(fresh, name), signal, (size) =>
          onProgress(Math.min(1, (there += size) / all)),
        );
      }
      // One that lacks files, for example because the user deleted them.
      await rm(folder, { recursive: true, force: true, maxRetries: 5 });
      await rename(fresh, folder);
    } finally {
      await rm(fresh, { recursive: true, force: true, maxRetries: 5 });
    }
    await removeOld(join(folder, '..'), basename(folder)).catch(console.error);
    return folder;
  }

  private async save(
    name: string,
    { url, sha256, size }: ProgramFile,
    path: string,
    signal: AbortSignal,
    onData: (size: number) => void,
  ): Promise<void> {
    const { hostname, pathname } = new URL(url);
    let response: Response;
    try {
      response = await this.request(url, { signal });
    } catch (error) {
      signal.throwIfAborted();
      const reason = (error as Error).message;
      throw new Error(`Could not download ${name} from ${hostname}. ${reason}`, { cause: error });
    }
    if (!response.ok || !response.body) {
      throw new Error(`Could not download ${name}: ${hostname} answered ${response.status}.`);
    }
    // Some servers say that it is packed, and then it was unpacked on the way.
    const isPacked =
      pathname.endsWith('.gz') &&
      !name.endsWith('.gz') &&
      response.headers.get('content-encoding') !== 'gzip';
    const wrong = new Error(
      `The ${name} from ${hostname} is not the one that the package expects.`,
    );
    const hash = createHash('sha256');
    let got = 0;
    const check = async function* (source: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
      for await (const data of source) {
        got += data.length;
        // Before it fills the disk.
        if (got > size) throw wrong;
        hash.update(data);
        onData(data.length);
        yield data;
      }
    };
    const body = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
    const file = createWriteStream(path, { mode: 0o755 });
    try {
      await (isPacked
        ? pipeline(body, createGunzip(), check, file, { signal })
        : pipeline(body, check, file, { signal }));
    } catch (error) {
      signal.throwIfAborted();
      if (error === wrong) throw error;
      const reason = (error as Error).message;
      throw new Error(`Could not download ${name}. ${reason}`, { cause: error });
    }
    if (got !== size || hash.digest('hex') !== sha256) throw wrong;
  }
}

/** Whether all files are there. Only a finished download can be in this folder. */
async function isComplete(folder: string, files: ProgramFiles): Promise<boolean> {
  if (!existsSync(folder)) return false;
  for (const [name, { size }] of Object.entries(files)) {
    const found = await stat(join(folder, name)).catch(() => null);
    if (found?.size !== size) return false;
  }
  return true;
}

/** Deletes what a package has not asked for in a long time, and what a closed Easel left. */
async function removeOld(folder: string, current: string): Promise<void> {
  for (const name of await readdir(folder)) {
    const path = join(folder, name);
    const { mtimeMs } = await stat(path);
    if (name === current || Date.now() - mtimeMs < KEPT_MS) continue;
    await rm(path, { recursive: true, force: true });
  }
}
