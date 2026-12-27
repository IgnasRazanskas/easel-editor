import { cp, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { ANIM_GRAPH_FILE_EXTENSION } from '../../shared/anim-graph';
import { isSpritePath, parseSprite, SPRITE_FILE_EXTENSION } from '../../shared/sprites';
import { SCENE_FILE_EXTENSION } from '../../shared/ipc';
import { MATERIAL_FILE_EXTENSION } from '../../shared/materials';
import { POST_PROCESSING_FILE_EXTENSION } from '../../shared/post-processing';
import {
  fileNameProblem,
  isInScripts,
  PACKAGES_FOLDER,
  SCRIPTS_FOLDER,
  type FileMove,
} from '../../shared/project';
import type { NewScriptTemplate } from '../../shared/packages';
import {
  fillScriptTemplate,
  scriptNameProblem,
  scriptTemplate,
} from '../../shared/script-template';
import { mapComponentReferences, mapTexts } from '../../shared/scripts';
import { stateOfFolder } from './package-states';
import { packageList } from './template/easel-packages.mjs';

/*
 * What the Project panel can do with files. All paths are relative to `root`, the `public` folder of
 * a project. Nothing outside of it and the folder for scripts can be reached. The errors are meant
 * for the user.
 */

/** Where the folder for scripts is in the Project panel. */
const SHOWN_SCRIPTS_FOLDER = basename(SCRIPTS_FOLDER);

/** Keeps compound extensions such as `.mesh.glb` together when adding a suffix to a file name. */
export const ASSET_FILE_EXTENSION =
  /(?:\.(?:scene|prefab|material|postprocessing|animgraph|sprite|lightmap)\.json|\.(?:mesh|anim)\.glb|\.[^.]+)$/i;

export async function createFolder(root: string, path: string): Promise<void> {
  const folder = inside(root, path);
  checkName(path);
  if (isTakenByScripts(root, folder) || (await identify(folder))) {
    throw new Error(`There already is something named ${shown(path)}.`);
  }
  await mkdir(folder, { recursive: true });
}

/**
 * Writes a new script from a template, in the scripts folder or a folder in it.
 * @param from The template of a package. Without one, it is that of Easel.
 */
export async function createScript(
  root: string,
  path: string,
  from?: NewScriptTemplate,
): Promise<void> {
  const file = inside(root, path);
  checkName(path);
  if (!isInside(resolve(root, SCRIPTS_FOLDER), file)) {
    throw new Error('Scripts can only be created in the scripts folder.');
  }
  const problem = scriptNameProblem(basename(file), from?.file);
  if (problem !== null) throw new Error(`${basename(file)} cannot be a script. ${problem}`);
  const contents = from
    ? fillScriptTemplate(await readTemplate(dirname(root), from), basename(file))
    : scriptTemplate(basename(file));
  if (contents === null) throw new Error(`${basename(file)} is not the name of a script.`);
  if (await identify(file)) throw new Error(`There already is a ${shown(path)}.`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, contents, { encoding: 'utf8', flag: 'wx' });
}

/** Only files that a package of the project offers for that. */
async function readTemplate(project: string, from: NewScriptTemplate): Promise<string> {
  const item = packageList(project).find(
    ({ name, available }) => available && name === from.package,
  );
  const { scriptTemplates = [] } = item?.folder ? stateOfFolder(item.name, item.folder).needs : {};
  if (!item?.folder || !scriptTemplates.some(({ file }) => file === from.file)) {
    throw new Error(`The package ${from.package} has no template ${from.file} anymore.`);
  }
  return readFile(join(item.folder, from.file), 'utf8');
}

/** The kinds of files that {@link createFile} writes. */
const CREATED_EXTENSIONS = [
  SCENE_FILE_EXTENSION,
  MATERIAL_FILE_EXTENSION,
  POST_PROCESSING_FILE_EXTENSION,
  ANIM_GRAPH_FILE_EXTENSION,
  SPRITE_FILE_EXTENSION,
] as const;

/**
 * Writes a new document. The game loads them as they are, so they cannot
 * be in the scripts folder, which only holds code that is built.
 * @param contents What the file holds, which the editor makes.
 */
export async function createFile(
  root: string,
  path: string,
  contents: string,
  atlas?: Uint8Array,
): Promise<void> {
  const file = inside(root, path);
  checkName(path);
  if (!CREATED_EXTENSIONS.some((extension) => path.endsWith(`.${extension}`))) {
    const names = CREATED_EXTENSIONS.map((extension) => `Name.${extension}`);
    throw new Error(`A new file is named like ${names.join(' or ')}.`);
  }
  if (isInside(resolve(root, SCRIPTS_FOLDER), file)) {
    throw new Error(`${basename(path)} cannot be in the scripts folder, which is only for code.`);
  }
  if (await identify(file)) throw new Error(`There already is a ${shown(path)}.`);
  await mkdir(dirname(file), { recursive: true });
  let png: string | undefined;
  if (atlas) {
    const texture = path.slice(0, -SPRITE_FILE_EXTENSION.length) + 'png';
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (
      !isSpritePath(path) ||
      parseSprite(contents).texture !== texture ||
      !signature.every((byte, i) => atlas[i] === byte)
    ) {
      throw new Error('Expected a matching sprite and PNG atlas.');
    }
    png = inside(root, texture);
    await writeFile(png, atlas, { flag: 'wx' });
  }
  try {
    await writeFile(file, contents, { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (png) await rm(png);
    throw error;
  }
}

/** Writes a file of any kind, also over the one that is there. */
export async function writeAsset(
  root: string,
  path: string,
  contents: string | Uint8Array,
): Promise<void> {
  const file = inside(root, path);
  if (isInside(resolve(root, SCRIPTS_FOLDER), file)) {
    throw new Error(`${basename(path)} cannot be in the scripts folder, which is only for code.`);
  }
  const names = relative(root, file).split(sep);
  if (isTakenByScripts(root, resolve(root, names[0]!))) {
    throw new Error(`The folder ${names[0]!} in public is not used, because it is for code.`);
  }
  for (const name of names) {
    const problem = fileNameProblem(name);
    if (problem) throw new Error(problem);
    if (name.startsWith('.')) throw new Error(`${name} would be hidden, so it is not an asset.`);
  }
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, contents);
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
  const scripts = resolve(root, SCRIPTS_FOLDER);
  for (const { move, source, target } of steps) {
    checkName(move.to);
    const sourceId = await identify(source);
    if (!sourceId) throw new Error(`${shown(move.from)} does not exist anymore.`);
    if (isInside(source, target)) {
      throw new Error(`${shown(move.from)} cannot be moved into itself.`);
    }
    if (isInside(scripts, source) !== isInside(scripts, target)) {
      throw new Error(whyNotMoved(basename(source), isInside(scripts, target)));
    }
    const targetId = await identify(target);
    // It is the same one if only the case of its name changes, on Windows and macOS.
    const isTaken = (targetId !== null && targetId !== sourceId) || isTakenByScripts(root, target);
    if (isTaken || targets.has(target)) throw new Error(`There already is a ${shown(move.to)}.`);
    targets.add(target);
  }
  for (const { move, source, target } of steps) {
    await mkdir(dirname(target), { recursive: true });
    const leftover = await renameOrCopy(source, target);
    moved.push(move);
    if (leftover) throw new Error(leftover);
  }
}

/** Errors that Windows gives when a program has a file in a folder open, and often only briefly. */
const LOCKED_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

/** How long to wait before each new attempt to rename something that is in use, in milliseconds. */
const RETRY_DELAYS_MS = [50, 100, 200, 400];

/**
 * Renames a file or folder. A folder with files in it cannot be renamed on Windows while another
 * program, such as a code editor, has one of them open. After a few tries it is copied instead,
 * and the old one removed as far as it can be.
 * @returns What is wrong if the old folder could not be removed completely, otherwise null.
 */
export async function renameOrCopy(source: string, target: string): Promise<string | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(source, target);
      return null;
    } catch (error) {
      if (!isLocked(error)) throw error;
      const delay = RETRY_DELAYS_MS[attempt];
      if (delay === undefined) break;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  if (!(await stat(source)).isDirectory()) {
    throw new Error(`${basename(source)} is in use by another program, so it cannot be moved.`);
  }
  try {
    await cp(source, target, { recursive: true, errorOnExist: true, force: false });
  } catch {
    await rm(target, { recursive: true, force: true });
    throw new Error(`${basename(source)} is in use by another program, so it cannot be moved.`);
  }
  try {
    await rm(source, { recursive: true, maxRetries: 3, retryDelay: 100 });
    return null;
  } catch {
    return `${basename(source)} was copied to ${basename(target)}, but another program is using files in the old folder, so some of it is left. Close that program and delete the rest.`;
  }
}

function isLocked(error: unknown): boolean {
  return LOCKED_CODES.has((error as NodeJS.ErrnoException).code ?? '');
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
 * Changes the paths of assets that a scene, prefab, material or animation graph uses.
 * @param files New paths by old path.
 * @returns The new contents, or null if nothing changed.
 */
export function updateReferences(
  contents: string,
  files: ReadonlyMap<string, string>,
): string | null {
  // Most files do not use the one that moved, so do not parse them.
  if (![...files.keys()].some((path) => contents.includes(JSON.stringify(path)))) return null;
  let data: unknown;
  let isChanged = false;
  const follow = (text: string): string => {
    const next = files.get(text);
    isChanged ||= next !== undefined;
    return next ?? text;
  };
  try {
    data = mapReferences(JSON.parse(contents), follow);
  } catch {
    return null; // damaged; opening it tells what is wrong
  }
  return isChanged ? `${JSON.stringify(data, null, 2)}\n` : null;
}

/**
 * Gives every text of a document that can name an asset to `follow`, and puts what that returns in
 * its place.
 * @param document A parsed scene, prefab, material, sprite or the like, which this changes.
 */
export function mapReferences(document: unknown, follow: (text: string) => string): unknown {
  const data = document as {
    format?: string;
    texture?: string;
    frames?: { source?: string }[];
    settings?: object;
    objects?: { components?: { type?: unknown }[] }[];
  };
  if (data.format === 'easel-sprite' && data.texture) {
    data.texture = follow(data.texture);
    for (const frame of data.frames ?? []) {
      if (frame.source) frame.source = follow(frame.source);
    }
  } else if (data.objects) {
    // Object names can look like paths too. Only follow settings and components.
    if (data.settings) data.settings = mapTexts(data.settings, follow);
    for (const { components = [] } of data.objects) {
      for (const component of components) {
        Object.assign(component, mapComponentReferences(component.type, component, follow), {
          type: component.type,
        });
      }
    }
  } else {
    return mapTexts(data, follow);
  }
  return data;
}

/** The absolute path of an asset or script. Throws if the Project panel does not show it. */
export function inside(root: string, path: string): string {
  const full = resolve(root, path);
  const packages = resolve(root, PACKAGES_FOLDER);
  if (full === packages || isInside(packages, full)) {
    throw new Error('Manage linked files in the package folder.');
  }
  if (!isInside(root, full) && !isInside(resolve(root, SCRIPTS_FOLDER), full)) {
    throw new Error(`"${path}" is not in the assets of this project.`);
  }
  return full;
}

/** True if the Project panel shows the folder for scripts at this path. */
export function isTakenByScripts(root: string, path: string): boolean {
  return [SHOWN_SCRIPTS_FOLDER, PACKAGES_FOLDER].some(
    (folder) => relative(resolve(root, folder), path) === '',
  );
}

/** A path the way the Project panel shows it. */
function shown(path: string): string {
  return isInScripts(path) ? SHOWN_SCRIPTS_FOLDER + path.slice(SCRIPTS_FOLDER.length) : path;
}

/** The game builds scripts, and loads all other assets as they are, so it finds neither elsewhere. */
function whyNotMoved(name: string, intoScripts: boolean): string {
  const folder = `the ${SHOWN_SCRIPTS_FOLDER} folder`;
  return intoScripts
    ? `${name} cannot be moved into ${folder}, because the game could not load it from there.`
    : `${name} cannot be moved out of ${folder}, because the game only builds the code in there.`;
}

/** True for something in a folder, but not for the folder itself. Both are absolute paths. */
export function isInside(folder: string, path: string): boolean {
  const below = relative(folder, path);
  return below !== '' && !/^\.\.(?:[\\/]|$)/.test(below) && !isAbsolute(below);
}

function checkName(path: string): void {
  const problem = fileNameProblem(basename(path));
  if (problem) throw new Error(problem);
}

/** Tells files and folders apart, whatever the path. Null if there is nothing there. */
export async function identify(path: string): Promise<string | null> {
  try {
    const { dev, ino } = await stat(path, { bigint: true });
    return `${dev}:${ino}`;
  } catch {
    return null;
  }
}
