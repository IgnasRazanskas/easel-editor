import { randomUUID } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  utimes,
} from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { writeJson } from './json-file';
import { resolveInside } from './paths';
import { ownFoldersFile, readOwnFolders } from './template/easel-packages.mjs';

/** How many files are copied at the same time. */
const COPIES = 16;
/** How often a rename is tried: programs that Easel just stopped can hold files a moment longer. */
const TRIES = 4;
const RETRY_MS = 400;
const IN_USE = new Set(['EPERM', 'EACCES', 'EBUSY']);

export interface MoveHost {
  /** Moves the old folder to the system's trash, after its files were copied to another drive. */
  trash: (path: string) => Promise<void>;
  /** Throws if the project may not be moved now, such as when it was opened in the meantime. */
  check: () => Promise<void>;
  rename?: typeof rename;
}

/** Where a project goes when it is moved into a folder. Throws with a message for the user. */
export async function moveTarget(from: string, folder: string): Promise<string> {
  const name = basename(resolve(from));
  if (!name) throw new Error('A whole drive cannot be moved.');
  if ((await lstat(from)).isSymbolicLink()) {
    throw new Error(
      `${from} is a link to another folder. Move that folder, and open it from there.`,
    );
  }
  const to = join(resolve(folder), name);
  const realFolder = await realpath(folder);
  if (relative(await realpath(dirname(resolve(from))), realFolder) === '') {
    throw new Error(`${name} is already in this folder. Choose another one.`);
  }
  if (resolveInside(await realpath(from), realFolder) !== null) {
    throw new Error('A project cannot be moved into itself. Choose another folder.');
  }
  if (existsSync(to)) {
    throw new Error(
      `There is already something named ${name} in ${folder}. Choose another folder.`,
    );
  }
  return to;
}

/**
 * Moves the folder of a project to a path from {@link moveTarget}. If it fails, the project is still
 * where it was, and nothing is left at the new place.
 * @returns Why the old folder is still there too, after a move to another drive. Null if it is gone.
 */
export async function moveProject(from: string, to: string, host: MoveHost): Promise<unknown> {
  await moveTarget(from, dirname(to)); // much can have changed since it was chosen
  await host.check();
  try {
    await renameFolder(from, to, host.rename ?? rename);
    return null;
  } catch (error) {
    if (codeOf(error) !== 'EXDEV') throw error;
  }
  await copyProject(from, to, host.check);
  try {
    await host.trash(from);
    return null;
  } catch (error) {
    return error;
  }
}

async function renameFolder(from: string, to: string, move: typeof rename): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      return await move(from, to);
    } catch (error) {
      if (!IN_USE.has(codeOf(error) ?? '') || i === TRIES) throw error;
      await wait(RETRY_MS);
    }
  }
}

/** Copies to a folder beside the new one first, so a half copy never looks like the project. */
async function copyProject(from: string, to: string, check: () => Promise<void>): Promise<void> {
  const temporary = `${to}.moving-${randomUUID().slice(0, 8)}`;
  try {
    const entries = await listFolder(from);
    await copyEntries(entries, from, temporary, to);
    await checkCopy(entries, from, temporary);
    await check();
    if (existsSync(to)) throw new Error(`There is something at ${to} now.`);
    await renameFolder(temporary, to, rename);
  } catch (error) {
    await rm(temporary, { recursive: true, force: true, maxRetries: 3 }).catch((problem: unknown) =>
      console.error(`Could not delete ${temporary}`, problem),
    );
    throw error;
  }
}

interface Entry {
  /** Relative to the project. */
  path: string;
  kind: 'folder' | 'file' | 'link';
  size: number;
  modified: number;
}

/** Everything in a folder. A folder comes before what is in it. */
async function listFolder(root: string, folder = ''): Promise<Entry[]> {
  const found = await readdir(join(root, folder), { withFileTypes: true });
  const lists = await Promise.all(
    found.map(async (item): Promise<Entry[]> => {
      const path = join(folder, item.name);
      if (item.isDirectory()) {
        const inside = await listFolder(root, path);
        return [{ path, kind: 'folder', size: 0, modified: 0 }, ...inside];
      }
      if (item.isSymbolicLink()) return [{ path, kind: 'link', size: 0, modified: 0 }];
      if (!item.isFile()) return []; // such as a socket, which only means something to a program
      const { size, mtimeMs } = await lstat(join(root, path));
      return [{ path, kind: 'file', size, modified: mtimeMs }];
    }),
  );
  return lists.flat();
}

/** @param final Where the copy ends up, for links that lead to somewhere in the project. */
async function copyEntries(
  entries: readonly Entry[],
  from: string,
  to: string,
  final: string,
): Promise<void> {
  await mkdir(to);
  for (const { path, kind } of entries) if (kind === 'folder') await mkdir(join(to, path));
  const files = entries.filter(({ kind }) => kind === 'file').values();
  const work = async (): Promise<void> => {
    for (const { path, modified } of files) {
      await copyFile(join(from, path), join(to, path));
      // Easel tells by the time whether a file changed.
      await utimes(join(to, path), new Date(), new Date(modified));
    }
  };
  const results = await Promise.allSettled(Array.from({ length: COPIES }, work));
  // Only now, so that nothing is still being written when the copy is deleted.
  for (const result of results) if (result.status === 'rejected') throw result.reason;
  for (const { path, kind } of entries) {
    if (kind === 'link') await copyLink(join(from, path), join(to, path), from, final);
  }
}

async function copyLink(link: string, copy: string, from: string, final: string): Promise<void> {
  const target = await readlink(link);
  const inside = isAbsolute(target) ? resolveInside(from, target) : null;
  const next = inside === null ? target : join(final, relative(from, inside));
  const isFolder = await stat(link).then(
    (found) => found.isDirectory(),
    () => false,
  );
  // Windows lets everyone make junctions, but not other links. They need the whole path.
  const isJunction = process.platform === 'win32' && isFolder;
  const isRelative = !isAbsolute(next);
  if (isJunction && isRelative) {
    const full = resolve(dirname(link), next);
    const moved = resolveInside(from, full);
    await symlink(moved === null ? full : join(final, relative(from, moved)), copy, 'junction');
  } else {
    await symlink(next, copy, isJunction ? 'junction' : 'file');
  }
}

/** Throws if a file is missing in the copy, or if the project changed while it was copied. */
async function checkCopy(before: readonly Entry[], from: string, copy: string): Promise<void> {
  const describe = (entries: readonly Entry[], withTime: boolean): string =>
    entries
      .map(({ path, kind, size, modified }) =>
        [path, kind, size, withTime ? modified : ''].join('|'),
      )
      .sort()
      .join('\n');
  if (describe(before, true) !== describe(await listFolder(from), true)) {
    throw new Error('Files of the project changed while they were copied.');
  }
  if (describe(before, false) !== describe(await listFolder(copy), false)) {
    throw new Error('Not all files of the project were copied.');
  }
}

/** Lets a project that is somewhere else now keep the package folders chosen for it. */
export function moveOwnFolders(from: string, to: string): void {
  const list = readOwnFolders();
  const key = Object.keys(list.projects).find((path) => relative(path, from) === '');
  if (key === undefined) return;
  const folders = list.projects[key]!;
  delete list.projects[key];
  list.projects[realpathSync(to)] = folders;
  writeJson(ownFoldersFile(), list);
}

function codeOf(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}
