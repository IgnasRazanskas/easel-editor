import { constants } from 'node:fs';
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { GAME_SETTINGS_PATH } from '../../shared/game-settings';
import {
  ANIM_EVENTS_PATH,
  ASSET_TAGS_PATH,
  FONT_SETTINGS_PATH,
  isInScripts,
  PREFAB_FILE_EXTENSION,
  PUBLIC_FOLDER,
  SCRIPTS_FOLDER,
  TEXTURE_SETTINGS_PATH,
  type FileMove,
} from '../../shared/project';
import { asRecord, isRecord } from '../../shared/records';
import {
  ASSET_FILE_EXTENSION,
  inside,
  isInside,
  isTakenByScripts,
  updateReferences,
} from './file-changes';

/**
 * Copies files as they are on disk, without the conversions used for desktop imports.
 * Records each completed copy if a later one fails.
 */
export async function copyFiles(
  root: string,
  paths: readonly string[],
  folder: string | null,
  copied: FileMove[],
): Promise<void> {
  const publicFolder = resolve(root);
  const scripts = resolve(root, SCRIPTS_FOLDER);
  const settings = [
    ASSET_TAGS_PATH,
    TEXTURE_SETTINGS_PATH,
    FONT_SETTINGS_PATH,
    ANIM_EVENTS_PATH,
    GAME_SETTINGS_PATH,
  ].map((path) => resolve(root, path.slice(PUBLIC_FOLDER.length)));
  for (const from of paths) {
    const source = inside(root, from);
    const destination = folder === null ? dirname(source) : resolve(root, folder);
    const assets = !isInScripts(from);
    const area = assets ? publicFolder : scripts;
    if (destination !== area && !isInside(area, destination)) {
      throw new Error(`${basename(source)} cannot be copied between Assets and scripts.`);
    }
    const actualArea = await realpath(area);
    const actualSource = await realpath(source);
    const actualDestination = await realpath(destination);
    if (
      !isInside(actualArea, actualSource) ||
      (actualDestination !== actualArea && !isInside(actualArea, actualDestination))
    ) {
      throw new Error('Files can only be copied within their project folders.');
    }
    if (actualDestination === actualSource || isInside(actualSource, actualDestination)) {
      throw new Error(`${basename(source)} cannot be copied into itself.`);
    }
    const isFolder = (await lstat(source)).isDirectory();
    const name = basename(source);
    const extension = isFolder ? '' : (ASSET_FILE_EXTENSION.exec(name)?.[0] ?? '');
    const stem = name.slice(0, name.length - extension.length);
    for (let i = 0; ; i++) {
      const target = join(destination, i === 0 ? name : `${stem} ${i}${extension}`);
      if (
        isTakenByScripts(root, target) ||
        settings.some((path) => relative(path, target) === '') ||
        (await exists(target))
      )
        continue;
      try {
        // Claim the name without replacing a file or merging with a folder.
        if (isFolder) await mkdir(target);
        else await copyOneFile(source, target, assets);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue;
        throw error;
      }
      if (isFolder) {
        try {
          await copyFolder(source, target, assets);
        } catch (error) {
          await rm(target, { recursive: true, force: true });
          throw error;
        }
      }
      copied.push({ from, to: relative(root, target).split(sep).join('/') });
      break;
    }
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

async function copyFolder(source: string, target: string, assets: boolean): Promise<void> {
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = join(source, entry.name);
    const to = join(target, entry.name);
    if (entry.isDirectory()) {
      await mkdir(to);
      await copyFolder(from, to, assets);
    } else if (entry.isFile()) {
      await copyOneFile(from, to, assets);
    }
  }
}

async function copyOneFile(source: string, target: string, assets: boolean): Promise<void> {
  if (!(await lstat(source)).isFile())
    throw new Error(`${basename(source)} is not a regular file.`);
  if (assets && source.endsWith(`.${PREFAB_FILE_EXTENSION}`)) {
    const contents = await readFile(source, 'utf8');
    await writeFile(target, copyPrefab(contents), { flag: 'wx' });
  } else {
    await copyFile(source, target, constants.COPYFILE_EXCL);
  }
}

/** A prefab's identity is its root object's id. References to its root follow the new id. */
function copyPrefab(contents: string): string {
  let data: Record<string, unknown>;
  try {
    data = asRecord(JSON.parse(contents));
  } catch {
    return contents; // The editor can still copy a damaged file.
  }
  if (
    data.format !== 'easel-prefab' ||
    !Array.isArray(data.objects) ||
    !data.objects.every(isRecord)
  )
    return contents;
  const id = data.objects[0]?.id;
  if (typeof id !== 'string') return contents;
  const next = randomUUID();
  const updated = updateReferences(contents, new Map([[id, next]]));
  const copy = updated === null ? data : (JSON.parse(updated) as typeof data);
  const objects = (copy.objects as unknown[]).map(asRecord);
  objects[0]!.id = next;
  for (const object of objects) {
    if (object.parent === id) object.parent = next;
  }
  return `${JSON.stringify({ ...copy, objects }, null, 2)}\n`;
}
