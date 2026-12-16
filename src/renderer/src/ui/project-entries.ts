import { BUILTIN_MESHES, type BuiltinMesh } from '../../../shared/builtin-assets';
import { SCENE_FILE_EXTENSION } from '../../../shared/ipc';
import { PREFAB_FILE_EXTENSION } from '../../../shared/project';
import type { ScriptInfo } from '../../../shared/scripts';
import { labelFromName } from '../core/naming';
import type { Prefab } from '../core/prefabs/prefab';
import type { ProjectLibrary } from '../core/project-library';

/** Something in a folder of the Project panel. */
export type ProjectEntry = {
  /** Tells entries apart, also after the project was read again. It is the path, if it has one. */
  key: string;
  name: string;
} & (
  | { kind: 'folder' | 'file'; path: string }
  | { kind: 'prefab'; path: string; prefab: Prefab }
  | { kind: 'script'; script: ScriptInfo }
  | { kind: 'mesh'; mesh: BuiltinMesh }
);

export interface ProjectFolder {
  /** Like the one of entries, but `folder:` and the path if it has one. */
  key: string;
  name: string;
  /** How deep it is in the tree, starting at 0. */
  depth: number;
  /** Path below the project's `public` folder. Null for folders that are not on disk. */
  path: string | null;
  /** It comes with the editor: you can use what is in it, but not change it. */
  isBuiltIn: boolean;
  /** Shown instead of tiles when the folder has none. */
  emptyText: string;
  entries: () => ProjectEntry[];
}

/** Key of the folder with what comes with the editor. */
export const BUILT_IN_FOLDER = 'built-in';

/** The folders of the project as a tree, and after them the ones that are not on disk. */
export function listFolders(library: ProjectLibrary): ProjectFolder[] {
  const paths = folderPaths(library);
  const onDisk = paths.map((path): ProjectFolder => ({
    key: folderKey(path),
    name: path === '' ? 'Assets' : nameOf(path),
    depth: path === '' ? 0 : path.split('/').length,
    path,
    isBuiltIn: false,
    emptyText: 'Drag an object from the Hierarchy here to make a prefab of it',
    entries: () => entriesIn(library, path, paths),
  }));
  const scripts: ProjectFolder = {
    key: 'scripts',
    name: 'Scripts',
    depth: 0,
    path: null,
    isBuiltIn: false,
    emptyText: 'No scripts found in this project',
    entries: () => library.scripts.map(scriptEntry),
  };
  const builtIn: ProjectFolder = {
    key: BUILT_IN_FOLDER,
    name: 'Built-in',
    depth: 0,
    path: null,
    isBuiltIn: true,
    emptyText: '',
    entries: () =>
      BUILTIN_MESHES.map((mesh) => ({ key: mesh.ref, name: mesh.name, kind: 'mesh', mesh })),
  };
  return [...onDisk, scripts, builtIn];
}

/** Folders first, then prefabs, then other files; each of them by name. */
function entriesIn(
  library: ProjectLibrary,
  folder: string,
  folders: readonly string[],
): ProjectEntry[] {
  const isHere = ({ path }: { path: string }): boolean => parentOf(path) === folder;
  const prefabs = library.prefabs.all.filter(isHere);
  const prefabPaths = new Set(prefabs.map((prefab) => prefab.path));
  const files = library.files.filter((file) => isHere(file) && !prefabPaths.has(file.path));
  return [
    ...byName(folders.filter((path) => isHere({ path })).map(folderEntry)),
    ...byName(
      prefabs.map((prefab): ProjectEntry => {
        const { path, name } = prefab;
        return { key: path, name, kind: 'prefab', path, prefab };
      }),
    ),
    ...byName(
      files.map(({ path }): ProjectEntry => {
        const name = nameOf(path).slice(0, -hiddenExtension(path).length || undefined);
        return { key: path, name, kind: 'file', path };
      }),
    ),
  ];
}

/** `Enemy` comes before `Enemy Variant`, which is not so for their files. */
function byName(entries: ProjectEntry[]): ProjectEntry[] {
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

function folderEntry(path: string): ProjectEntry {
  return { key: path, name: nameOf(path), kind: 'folder', path };
}

function scriptEntry(script: ScriptInfo): ProjectEntry {
  const key = `script:${script.path}#${script.name}`;
  return { key, name: labelFromName(script.name), kind: 'script', script };
}

/** Every folder below `public`, and `''` for that one itself. */
function folderPaths(library: ProjectLibrary): string[] {
  const paths = new Set(['', ...library.folders]);
  // A prefab can be in a folder that was only just created for it.
  for (const { path } of library.files) {
    for (let p = parentOf(path); p; p = parentOf(p)) paths.add(p);
  }
  return [...paths].sort(comparePaths);
}

/** What some files and folders contain, counting everything inside of the folders. */
export function countContents(
  library: ProjectLibrary,
  paths: readonly string[],
): { folders: number; files: number; size: number } {
  const isIn = (path: string): boolean => paths.some((p) => isBelow(path, p));
  const files = library.files.filter(({ path }) => paths.includes(path) || isIn(path));
  return {
    folders: folderPaths(library).filter(isIn).length,
    files: files.length,
    size: files.reduce((sum, file) => sum + file.size, 0),
  };
}

// --- Paths below `public`, such as `prefabs/Enemy.prefab.json` ---------------------------------

export function folderKey(path: string): string {
  return `folder:${path}`;
}

/** The folder a file or folder is in: `''` at the top, and null for the top itself. */
export function parentOf(path: string): string | null {
  if (path === '') return null;
  return path.slice(0, Math.max(0, path.lastIndexOf('/')));
}

export function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function joinPath(folder: string, name: string): string {
  return folder === '' ? name : `${folder}/${name}`;
}

/** True if a file or folder is inside a folder, at any depth. */
export function isBelow(path: string, folder: string): boolean {
  return folder === '' ? path !== '' : path.startsWith(`${folder}/`);
}

/** The end of the file name that the panel leaves out, because the icon already says it. */
export function hiddenExtension(path: string): string {
  const extensions = [`.${PREFAB_FILE_EXTENSION}`, `.${SCENE_FILE_EXTENSION}`];
  return extensions.find((extension) => path.endsWith(extension)) ?? '';
}

/** Sorts folders like a tree: each one is followed by what is inside of it. */
function comparePaths(a: string, b: string): number {
  const [left, right] = [a, b].map((path) => (path === '' ? [] : path.split('/'))) as [
    string[],
    string[],
  ];
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const order = left[i]!.localeCompare(right[i]!);
    if (order !== 0) return order;
  }
  return left.length - right.length;
}
