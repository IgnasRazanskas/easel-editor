import { ANIM_GRAPH_FILE_EXTENSION, isAnimGraphPath } from '../../../shared/anim-graph';
import {
  isSpritePath,
  pieceKey,
  SPRITE_FILE_EXTENSION,
  type SpriteFrame,
} from '../../../shared/sprites';
import { BUILTIN_MESHES, type BuiltinMesh } from '../../../shared/builtin-assets';
import { SCENE_FILE_EXTENSION } from '../../../shared/ipc';
import { isMaterialPath, MATERIAL_FILE_EXTENSION } from '../../../shared/materials';
import {
  isPostProcessingPath,
  POST_PROCESSING_FILE_EXTENSION,
} from '../../../shared/post-processing';
import {
  ANIM_FILE_EXTENSION,
  isClipPath,
  isMeshPath,
  isModelPath,
  MESH_FILE_EXTENSION,
} from '../../../shared/models/model-files';
import { isImagePath } from '../../../shared/texture-settings';
import {
  isInScripts,
  isInPackages,
  PACKAGES_FOLDER,
  PREFAB_FILE_EXTENSION,
  SCRIPTS_FOLDER,
  toAssetPath,
  toProjectPath,
} from '../../../shared/project';
import type { ScriptInfo } from '../../../shared/scripts';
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
  /** A file with one or more scripts in it. */
  | { kind: 'script'; path: string; scripts: readonly ScriptInfo[] }
  /** One that is in none of the folders here, so it can be used but not changed. */
  | { kind: 'script'; scripts: readonly ScriptInfo[] }
  | { kind: 'mesh'; mesh: BuiltinMesh }
  /** One frame of a sprite, by the path of that. Only listed where a frame can be chosen. */
  | { kind: 'piece'; sprite: string; texture: string; frame: SpriteFrame }
);

export interface ProjectFolder {
  /** Like the one of entries, but `folder:` and the path if it has one. */
  key: string;
  name: string;
  /** How deep it is in the tree, starting at 0. */
  depth: number;
  /** True if there are folders in it, which the tree can show or hide. */
  hasFolders: boolean;
  /** Relative to the project's `public` folder. Null for folders that are not on disk. */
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
  /** A folder, followed by what is inside of it. */
  const tree = (path: string, depth: number): ProjectFolder[] => {
    const inside = paths.filter((p) => parentOf(p) === path);
    inside.sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    const folder: ProjectFolder = {
      key: folderKey(path),
      name: path === '' ? 'Assets' : path === PACKAGES_FOLDER ? 'Packages' : nameOf(path),
      depth,
      hasFolders: inside.length > 0,
      path,
      isBuiltIn: false,
      emptyText: isInPackages(path)
        ? 'No linked files in this folder'
        : isInScripts(path)
          ? 'No scripts in this folder yet'
          : 'Drag models, images and other files here, or an object to make a prefab of it',
      entries: () => entriesIn(library, path, paths),
    };
    return [folder, ...inside.flatMap((p) => tree(p, depth + 1))];
  };
  const builtIn: ProjectFolder = {
    key: BUILT_IN_FOLDER,
    name: 'Built-in',
    depth: 0,
    hasFolders: false,
    path: null,
    isBuiltIn: true,
    emptyText: '',
    entries: meshEntries,
  };
  const packages = paths.includes(PACKAGES_FOLDER) ? tree(PACKAGES_FOLDER, 0) : [];
  return [...tree('', 0), ...packages, builtIn];
}

/** The kinds of entries that a search can be limited to. */
export type EntryType =
  | 'prefab'
  | 'mesh'
  | 'sprite'
  | 'texture'
  | 'audio'
  | 'material'
  | 'postProcessing'
  | 'script'
  | 'scene'
  | 'animation'
  | 'model'
  | 'font'
  | 'other';

/** The types in the order of the filter's list, with their names. */
export const ENTRY_TYPES: readonly { type: EntryType; label: string }[] = [
  { type: 'prefab', label: 'Prefabs' },
  { type: 'mesh', label: 'Meshes' },
  { type: 'sprite', label: 'Sprites' },
  { type: 'texture', label: 'Textures' },
  { type: 'audio', label: 'Audio' },
  { type: 'material', label: 'Materials' },
  { type: 'postProcessing', label: 'Post-Processing' },
  { type: 'script', label: 'Scripts' },
  { type: 'scene', label: 'Scenes' },
  { type: 'animation', label: 'Animations' },
  { type: 'model', label: 'Models' },
  { type: 'font', label: 'Fonts' },
  { type: 'other', label: 'Other files' },
];

const AUDIO = /\.(?:aac|flac|m4a|mp3|ogg|opus|wav)$/i;
const FONT = /\.(?:otf|ttf|woff2?)$/i;

export function isAudioPath(path: string): boolean {
  return AUDIO.test(path);
}

/**
 * What kind of thing an entry is. Null for folders, which are none of these. A mesh is a built-in
 * one or a `.mesh.glb` file, and a model a `.glb` or `.gltf` file that can be split into assets.
 */
export function entryType(entry: ProjectEntry): EntryType | null {
  switch (entry.kind) {
    case 'folder':
      return null;
    case 'prefab':
      return 'prefab';
    case 'script':
      return 'script';
    case 'mesh':
      return 'mesh';
    case 'piece':
      return 'sprite';
    case 'file': {
      const { path } = entry;
      if (isMeshPath(path)) return 'mesh';
      if (isSpritePath(path)) return 'sprite';
      if (isImagePath(path)) return 'texture';
      if (isAudioPath(path)) return 'audio';
      if (isMaterialPath(path)) return 'material';
      if (isPostProcessingPath(path)) return 'postProcessing';
      if (path.endsWith(`.${SCENE_FILE_EXTENSION}`)) return 'scene';
      if (isClipPath(path) || isAnimGraphPath(path)) return 'animation';
      if (isModelPath(path)) return 'model';
      if (FONT.test(path)) return 'font';
      return 'other';
    }
  }
}

/**
 * Everything in any folder, built-in ones too, whose name has all the words of a search in it,
 * whatever their case. Folders come first, and each part is sorted by name.
 * @param types Leaves out everything that is not one of these, which includes the folders.
 * @param pieces Whether to look for the frames of sprites too.
 */
export function searchEntries(
  library: ProjectLibrary,
  search: string,
  types?: readonly EntryType[],
  pieces = false,
): ProjectEntry[] {
  const words = search.toLowerCase().split(/\s+/);
  const folders = folderPaths(library);
  const listing = listFiles(library); // once for all folders
  const all = [
    ...folders.flatMap((folder) => entriesIn(library, folder, folders, listing)),
    ...meshEntries(),
  ];
  const isFolder = ({ kind }: ProjectEntry): number => Number(kind === 'folder');
  return (pieces ? withPieces(library, all) : all)
    .filter(({ name }) => words.every((word) => name.toLowerCase().includes(word)))
    .filter((entry) => {
      const type = entryType(entry);
      return !types || (type !== null && types.includes(type));
    })
    .sort((a, b) => isFolder(b) - isFolder(a) || a.name.localeCompare(b.name));
}

/** Adds the frames of sprites that have more than one, each after its sprite. */
export function withPieces(
  library: ProjectLibrary,
  entries: readonly ProjectEntry[],
): ProjectEntry[] {
  return entries.flatMap((entry) => {
    const sprite = entry.kind === 'file' ? library.sprites.get(entry.path) : undefined;
    if (!sprite || sprite.frames.length === 1) return [entry];
    const pieces = sprite.frames.map((frame): ProjectEntry => {
      const { key } = entry;
      const { name } = frame;
      const { texture } = sprite;
      return { key: pieceKey(key, name), name, kind: 'piece', sprite: key, texture, frame };
    });
    return [entry, ...pieces];
  });
}

function meshEntries(): ProjectEntry[] {
  return BUILTIN_MESHES.map((mesh) => ({ key: mesh.ref, name: mesh.name, kind: 'mesh', mesh }));
}

/** The files of the project, and its scripts by the files they are in. */
function listFiles(library: ProjectLibrary) {
  return { files: library.files, scripts: scriptsByFile(library) };
}

/**
 * Folders first, then prefabs, then other files; each of them by name. Scripts that are elsewhere
 * in the project come last in the folder for scripts, so that all of them can be found.
 */
function entriesIn(
  library: ProjectLibrary,
  folder: string,
  folders: readonly string[],
  listing = listFiles(library),
): ProjectEntry[] {
  const isHere = ({ path }: { path: string }): boolean => parentOf(path) === folder;
  const prefabs = library.prefabs.all.filter(isHere);
  const prefabPaths = new Set(prefabs.map((prefab) => prefab.path));
  const files = listing.files.filter((file) => isHere(file) && !prefabPaths.has(file.path));
  const { scripts } = listing;
  const elsewhere =
    folder === SCRIPTS_FOLDER ? [...scripts].filter(([path]) => toAssetPath(path) === null) : [];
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
        const found = scripts.get(toProjectPath(path));
        if (found) return { key: path, name, kind: 'script', path, scripts: found };
        return { key: path, name, kind: 'file', path };
      }),
    ),
    ...byName(
      elsewhere.map(([path, found]): ProjectEntry => {
        return { key: `script:${path}`, name: nameOf(path), kind: 'script', scripts: found };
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

/** The scripts of the project by their files, whose paths are relative to the project. */
function scriptsByFile(library: ProjectLibrary): Map<string, ScriptInfo[]> {
  const files = new Map<string, ScriptInfo[]>();
  for (const script of library.scripts) {
    files.set(script.path, [...(files.get(script.path) ?? []), script]);
  }
  return files;
}

/** Every folder in `Assets`, and `''` for that one itself. */
function folderPaths(library: ProjectLibrary): string[] {
  const paths = new Set(['', SCRIPTS_FOLDER, ...library.folders]);
  if (library.folders.some(isInPackages)) paths.add(PACKAGES_FOLDER);
  // A prefab can be in a folder that was only just created for it.
  for (const { path } of library.files) {
    for (let p = parentOf(path); p; p = parentOf(p)) paths.add(p);
  }
  return [...paths];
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

// --- Paths relative to `public`, such as `prefabs/Enemy.prefab.json` ---------------------------

export function folderKey(path: string): string {
  return `folder:${path}`;
}

/** True for the folders that projects need where they are: they cannot be moved or deleted. */
export function isFixedFolder(path: string): boolean {
  return path === '' || path === SCRIPTS_FOLDER || isInPackages(path);
}

/** The folder a file or folder is in: `''` at the top, and null for the top itself. */
export function parentOf(path: string): string | null {
  if (path === '' || path === PACKAGES_FOLDER) return null;
  if (path === SCRIPTS_FOLDER) return ''; // where the panel shows it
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

/** Leaves out what is inside of another one of these, which goes along with that one. */
export function outermost(paths: readonly string[]): string[] {
  return paths.filter((path) => !paths.some((other) => isBelow(path, other)));
}

/** The kinds of files that only Easel has, or that it uses in its own way. */
const EASEL_FILES = [
  { extension: SPRITE_FILE_EXTENSION, type: 'Sprite', icon: 'image' },
  { extension: PREFAB_FILE_EXTENSION, type: 'Prefab', icon: 'prefab' },
  { extension: SCENE_FILE_EXTENSION, type: 'Scene', icon: 'scene' },
  { extension: MATERIAL_FILE_EXTENSION, type: 'Material', icon: 'material' },
  {
    extension: POST_PROCESSING_FILE_EXTENSION,
    type: 'Post-processing profile',
    icon: 'postProcessing',
  },
  { extension: MESH_FILE_EXTENSION, type: 'Mesh', icon: 'mesh' },
  { extension: ANIM_FILE_EXTENSION, type: 'Animation clip', icon: 'clip' },
  { extension: ANIM_GRAPH_FILE_EXTENSION, type: 'Animation graph', icon: 'animGraph' },
] as const;

/** What kind of file of Easel this is. Undefined for all others. */
export function easelFile(path: string): (typeof EASEL_FILES)[number] | undefined {
  return EASEL_FILES.find(({ extension }) => path.endsWith(`.${extension}`));
}

/** The end of the file name that the panel leaves out, because the icon already says it. */
export function hiddenExtension(path: string): string {
  const file = easelFile(path);
  return file ? `.${file.extension}` : '';
}

/** What a Mesh Renderer calls the mesh of an entry. Null if it is something else. */
export function meshRef(entry: ProjectEntry): string | null {
  if (entry.kind === 'mesh') return entry.mesh.ref;
  return entry.kind === 'file' && isMeshPath(entry.path) ? entry.path : null;
}
