// The builds that a project keeps, in `.easel/builds/<version>/`, to test an old one again later.
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { isVersion, type StoredBuild } from '../../shared/build';
import { asRecord } from '../../shared/records';
import { createPrivateFolder, privateFolder } from '../claude/private-folder';

const BUILDS_FOLDER = 'builds';
/** What a build is, next to its `game` and `server` folders. */
const DETAILS_FILE = 'build.json';
/** Folders that are being made or deleted. Versions never start like this. */
const PARTIAL = '.partial-';
const OLD = '.old-';

/** The folder of a build, which may not exist. */
export function storedBuildFolder(root: string, version: string): string {
  // It becomes part of a path that can be deleted.
  if (!isVersion(version)) throw new Error(`${version} is not a version.`);
  return join(privateFolder(root, BUILDS_FOLDER), version);
}

/** The builds that are kept, the newest first. */
export async function readBuilds(root: string): Promise<StoredBuild[]> {
  const names = await readdir(privateFolder(root, BUILDS_FOLDER)).catch(() => []);
  const builds = await Promise.all(names.filter(isVersion).map((name) => findBuild(root, name)));
  return builds.filter((build) => build !== null).sort((a, b) => b.date - a.date);
}

/** A build that is kept. Null if there is none with this version, or not a whole one. */
export async function findBuild(root: string, version: string): Promise<StoredBuild | null> {
  const folder = storedBuildFolder(root, version);
  let details: Record<string, unknown>;
  try {
    details = asRecord(JSON.parse(await readFile(join(folder, DETAILS_FILE), 'utf8')));
  } catch {
    return null;
  }
  const { date, minified, scenes, startScene } = details;
  const game = asRecord(details['game']);
  const server = asRecord(details['server']);
  // Someone may have deleted a part to save space.
  const has = (part: string): boolean => existsSync(join(folder, part));
  return {
    version,
    date: (typeof date === 'string' && Date.parse(date)) || 0,
    minified: minified === true,
    scenes: textsOf(scenes),
    startScene: typeof startScene === 'string' ? startScene : null,
    game: has('game') ? { files: numberOf(game['files']), bytes: numberOf(game['bytes']) } : null,
    server: has('server')
      ? { bytes: numberOf(server['bytes']), systems: textsOf(server['systems']) }
      : null,
  };
}

/**
 * Keeps a build, in place of one with the same version.
 * @param parts Folders with what was built, which are copied.
 * @param place Puts the build where the user wants it. If that fails, nothing is kept.
 */
export async function storeBuild(
  root: string,
  build: StoredBuild,
  parts: { game: string; server: string | null },
  place: () => Promise<void>,
): Promise<void> {
  const target = storedBuildFolder(root, build.version);
  createPrivateFolder(root, BUILDS_FOLDER);
  const builds = privateFolder(root, BUILDS_FOLDER);
  // Left by an editor that was closed meanwhile.
  for (const name of await readdir(builds)) {
    if (name.startsWith(PARTIAL) || name.startsWith(OLD)) await remove(join(builds, name));
  }
  const partial = join(builds, PARTIAL + build.version);
  const old = join(builds, OLD + build.version);
  try {
    await mkdir(partial);
    await cp(parts.game, join(partial, 'game'), { recursive: true });
    if (parts.server) await cp(parts.server, join(partial, 'server'), { recursive: true });
    const { date, ...details } = build;
    const contents = {
      format: 'easel-stored-build',
      formatVersion: 1,
      ...details,
      date: new Date(date).toISOString(),
    };
    await writeFile(join(partial, DETAILS_FILE), JSON.stringify(contents, null, 2) + '\n', 'utf8');
    await place();
    const isReplaced = existsSync(target);
    if (isReplaced) await moveAway(target, old, `Cannot replace build ${build.version}.`);
    try {
      await move(partial, target);
    } catch (error) {
      if (isReplaced) await move(old, target);
      throw error;
    }
  } finally {
    await remove(partial);
  }
  // What stays behind is deleted by the next build.
  await remove(old).catch(console.error);
}

/** Deletes a build for good. One that is gone already is fine. */
export async function removeBuild(root: string, version: string): Promise<void> {
  const folder = storedBuildFolder(root, version);
  if (!existsSync(folder)) return;
  const old = join(privateFolder(root, BUILDS_FOLDER), OLD + version);
  await remove(old);
  // Moved first, so that a build of which a file is in use is not left in pieces.
  await moveAway(folder, old, `Cannot delete build ${version}.`);
  await remove(old);
}

async function moveAway(from: string, to: string, problem: string): Promise<void> {
  try {
    await move(from, to);
  } catch (error) {
    throw new Error(`${problem} If its server is running or a file of it is open, close that.`, {
      cause: error,
    });
  }
}

/** Renames a folder. On Windows, a virus scanner can hold on to new files for a moment. */
async function move(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (attempt === 6) throw error;
      await wait(attempt * 50);
    }
  }
}

const remove = (path: string): Promise<void> =>
  rm(path, { recursive: true, force: true, maxRetries: 5 });

function numberOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function textsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((text) => typeof text === 'string') : [];
}
