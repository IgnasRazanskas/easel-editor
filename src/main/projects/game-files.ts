import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import prefabSupport from 'virtual:easel-prefab-bundle';
import history from './game-files-history.json';

/*
 * A game has copies of files of Easel, so that it runs without Easel. They stay as they are until
 * something needs newer ones.
 */

const TEMPLATE = './template/';

const templateFiles = import.meta.glob<string>(
  ['./template/easel-packages.mjs', './template/easel-packages.d.mts'],
  { query: '?raw', import: 'default', eager: true },
);

/** Reads the packages of a game for Vite. The types next to it are not in every game. */
export const PACKAGE_HELPER = 'easel-packages.mjs';
const HELPER_TYPES = 'easel-packages.d.mts';
/** Brings prefabs of packages up to date for Vite. It is made of the rules of the editor. */
const PREFAB_HELPER = '.easel/refresh-prefabs.mjs';

/** The files of a game that a newer one of Easel would replace, relative to its folder. */
export interface OutdatedFiles {
  files: string[];
  /** Those among them that someone changed. */
  changed: string[];
}

/** Finds out whether a game reads its packages like this Easel does. */
export function checkPackageHelper(root: string): OutdatedFiles {
  return check(root, [
    PACKAGE_HELPER,
    ...(existsSync(join(root, HELPER_TYPES)) ? [HELPER_TYPES] : []),
  ]);
}

function check(root: string, paths: readonly string[]): OutdatedFiles {
  const files: string[] = [];
  const changed: string[] = [];
  for (const path of paths) {
    const existing = read(join(root, path));
    if (existing !== null && codeOf(existing) === codeOf(contentsOf(path))) continue;
    files.push(path);
    if (existing !== null && isChanged(path, existing)) changed.push(path);
  }
  return { files, changed };
}

/**
 * Whether a file is none that Easel ever wrote. Nobody can tell for the one that is generated, so
 * {@link updateGameFiles} keeps that in the trash.
 */
function isChanged(path: string, contents: string): boolean {
  if (path === PREFAB_HELPER) return false;
  const known = (history as Record<string, string[]>)[path] ?? [];
  return !known.includes(codeOf(contents));
}

/** @param trash Gets the files that may have something in them that is nowhere else. */
export async function updateGameFiles(
  root: string,
  { files, changed }: OutdatedFiles,
  trash: (path: string) => Promise<void>,
): Promise<void> {
  for (const path of files) {
    const file = join(root, path);
    const isUnique = changed.includes(path) || path === PREFAB_HELPER;
    if (isUnique && existsSync(file)) await trash(file);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contentsOf(path));
  }
}

function contentsOf(path: string): string {
  return path === PREFAB_HELPER ? prefabSupport : (templateFiles[TEMPLATE + path] ?? '');
}

function read(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** The same with the line endings of any system. Like in scripts/game-files-history.mjs. */
export function codeOf(text: string): string {
  return createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex').slice(0, 16);
}
