import { mkdir, rename, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileNameProblem, type FileMove } from '../../shared/project';
import { mapTexts } from '../../shared/scripts';

/*
 * What the Project panel can do with files. All paths are below `root`, the `public` folder of a
 * project, and nothing outside of it can be reached. The errors are meant for the user.
 */

export async function createFolder(root: string, path: string): Promise<void> {
  const folder = inside(root, path);
  checkName(path);
  if (await identify(folder)) throw new Error(`There already is something named ${path}.`);
  await mkdir(folder, { recursive: true });
}

/**
 * Moves or renames files and folders, but never over something that exists.
 * @param moved Gets each move that was made, so they are known if a later one fails.
 */
export async function moveFiles(
  root: string,
  moves: readonly FileMove[],
  moved: FileMove[],
): Promise<void> {
  const steps = moves
    .map((move) => ({ move, source: inside(root, move.from), target: inside(root, move.to) }))
    .filter(({ source, target }) => source !== target);

  // Look at all of them first, so usually either everything is moved or nothing.
  const targets = new Set<string>();
  for (const { move, source, target } of steps) {
    checkName(move.to);
    const sourceId = await identify(source);
    if (!sourceId) throw new Error(`${move.from} does not exist anymore.`);
    if (isInside(source, target)) throw new Error(`${move.from} cannot be moved into itself.`);
    const targetId = await identify(target);
    // It is the same one if only the case of its name changes, on Windows and macOS.
    const isTaken = targetId !== null && targetId !== sourceId;
    if (isTaken || targets.has(target)) throw new Error(`There already is a ${move.to}.`);
    targets.add(target);
  }
  for (const { move, source, target } of steps) {
    await mkdir(dirname(target), { recursive: true });
    await rename(source, target);
    moved.push(move);
  }
}

export async function trashFiles(
  root: string,
  paths: readonly string[],
  trash: (path: string) => Promise<void>,
): Promise<void> {
  const targets = paths.map((path) => inside(root, path));
  for (const target of targets) {
    if (await identify(target)) await trash(target);
  }
}

/**
 * Changes the paths of assets that scripts in a scene or prefab use.
 * @param files New paths by old path.
 * @returns The new contents, or null if nothing changed.
 */
export function updateReferences(
  contents: string,
  files: ReadonlyMap<string, string>,
): string | null {
  // Most scenes do not use the file, so do not parse them.
  if (![...files.keys()].some((path) => contents.includes(JSON.stringify(path)))) return null;
  let data: { objects?: { components?: { attributes?: unknown }[] }[] };
  let isChanged = false;
  try {
    data = JSON.parse(contents) as typeof data;
    for (const component of (data.objects ?? []).flatMap((object) => object.components ?? [])) {
      if (component.attributes === undefined) continue; // not a script
      component.attributes = mapTexts(component.attributes, (text) => {
        const next = files.get(text);
        isChanged ||= next !== undefined;
        return next ?? text;
      });
    }
  } catch {
    return null; // damaged; opening it tells what is wrong
  }
  return isChanged ? `${JSON.stringify(data, null, 2)}\n` : null;
}

function inside(root: string, path: string): string {
  const full = resolve(root, path);
  if (!isInside(root, full)) throw new Error(`"${path}" is not in the assets of this project.`);
  return full;
}

function isInside(folder: string, path: string): boolean {
  const below = relative(folder, path);
  return below !== '' && !/^\.\.(?:[\\/]|$)/.test(below) && !isAbsolute(below);
}

function checkName(path: string): void {
  const problem = fileNameProblem(basename(path));
  if (problem) throw new Error(problem);
}

/** Tells files and folders apart, whatever the path. Null if there is nothing there. */
async function identify(path: string): Promise<string | null> {
  try {
    const { dev, ino } = await stat(path, { bigint: true });
    return `${dev}:${ino}`;
  } catch {
    return null;
  }
}
