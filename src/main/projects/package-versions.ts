import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync } from 'node:fs';
import { chmod, readdir, rename, rmdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { EDITOR_FOLDER } from './package-info';
import { resolveInside } from './paths';
import { removeFolder, type OpenRepository } from './repositories';
import {
  packageFiles,
  readLinks,
  versionFolder,
  versionsFolder,
} from './template/easel-packages.mjs';

/*
 * The versions of online packages on this computer. Each has a folder of its own that is never
 * changed, so any number of projects can use it, while others use another version.
 */

export const NOT_A_PACKAGE =
  'This repository is not a package. A package has index.js, scripts/, assets/, components/, game/ or editor/ at the top.';

/** Starts the names of folders that are being filled. */
const UNFINISHED = '.new-';

/**
 * Downloads a version, unless this computer has it.
 * @param name What the version is called, for messages.
 * @returns Its folder. One that exists is complete, and its commit was checked.
 */
export async function downloadVersion(
  open: OpenRepository,
  url: string,
  { name, commit }: { name: string; commit: string },
): Promise<string> {
  const folder = versionFolder(url, commit);
  if (existsSync(folder)) return folder;
  const repository = await open(url);
  if (!(await repository.has(commit))) {
    throw new Error(
      `${name} at ${commit.slice(0, 7)} is not part of ${url}. Its author may have replaced this version. Choose a version again.`,
    );
  }
  mkdirSync(versionsFolder(), { recursive: true });
  const unfinished = mkdtempSync(join(versionsFolder(), UNFINISHED));
  try {
    await repository.checkOut(commit, unfinished);
    const { scripts, assets, components, gameScripts } = await packageFiles(unfinished);
    const count = scripts.length + assets.length + components.length + gameScripts.length;
    const isPackage = count > 0 || existsSync(join(unfinished, EDITOR_FOLDER));
    if (!isPackage) throw new Error(NOT_A_PACKAGE);
    await setFilesWritable(unfinished, false);
    mkdirSync(dirname(folder), { recursive: true });
    await moveInPlace(unfinished, folder);
  } catch (error) {
    await setFilesWritable(unfinished, true);
    await removeFolder(unfinished);
    throw error;
  }
  return folder;
}

/** Other programs, such as a virus scanner, can hold on to new files for a moment. */
async function moveInPlace(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (attempt === 10) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 50));
    }
  }
}

/**
 * Keeps other programs from changing the files of a version by accident, such as a code editor
 * that opened one of its scripts: every project with this version would get the change.
 */
async function setFilesWritable(folder: string, isWritable: boolean): Promise<void> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isFile()) await chmod(join(entry.parentPath, entry.name), isWritable ? 0o644 : 0o444);
  }
}

/** True for the folder of a version that can be used by several projects. */
export function isVersionFolder(folder: string): boolean {
  const all = versionsFolder();
  return existsSync(all) && resolveInside(realpathSync(all), folder) !== null;
}

/** What {@link removeUnusedVersions} would remove. */
export interface UnusedVersions {
  folders: string[];
  /** Projects whose packages are not known, because they could not be read. */
  unread: string[];
}

/** @param projects The folders of all known projects. */
export function findUnusedVersions(projects: readonly string[]): UnusedVersions {
  const used = new Set<string>();
  const unread: string[] = [];
  for (const root of projects) {
    try {
      if (!existsSync(root)) throw new Error('It is gone');
      for (const { url, commit } of Object.values(readLinks(root).packages)) {
        if (url && commit) used.add(versionFolder(url, commit));
      }
    } catch {
      unread.push(root);
    }
  }
  const folders = foldersIn(versionsFolder())
    .filter((repository) => !repository.startsWith(UNFINISHED))
    .flatMap((repository) => {
      const inside = join(versionsFolder(), repository);
      return foldersIn(inside).map((commit) => join(inside, commit));
    });
  return { folders: folders.filter((folder) => !used.has(folder)), unread };
}

/** @param trash Moves a folder to the system's trash. */
export async function removeUnusedVersions(
  { folders }: UnusedVersions,
  trash: (path: string) => Promise<void>,
): Promise<void> {
  for (const folder of folders) {
    await setFilesWritable(folder, true); // the system may refuse to move them otherwise
    await trash(folder);
    await rmdir(dirname(folder)).catch(() => undefined); // it has other versions
  }
  // Downloads that did not get to their end, such as when the computer was turned off.
  for (const name of foldersIn(versionsFolder())) {
    if (name.startsWith(UNFINISHED)) await removeFolder(join(versionsFolder(), name));
  }
}

function foldersIn(folder: string): string[] {
  if (!existsSync(folder)) return [];
  const entries = readdirSync(folder, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory()).map(({ name }) => name);
}
