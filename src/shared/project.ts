import { ANIM_EVENTS_FILE, type AnimEventsByPath } from './anim-events';
import { ASSET_TAGS_FILE, type AssetTags } from './asset-tags';
import type { GameSettings } from './game-settings';
import type { MeshInfo } from './models/mesh-info';
import type { LocalPackage } from './packages';
import { asRecord } from './records';
import type { ScriptInfo } from './scripts';
import { FONT_SETTINGS_FILE, type FontSettingsByPath } from './font-settings';
import { TEXTURE_SETTINGS_FILE, type TextureSettingsByPath } from './texture-settings';

/** A project is the folder of a Vite + PlayCanvas app: the one with `package.json` in it. */
export interface ProjectInfo {
  path: string;
  name: string;
}

/** A project in the launcher's list. */
export interface RecentProject extends ProjectInfo {
  /** When it was last opened, in milliseconds since 1970. */
  lastOpened: number;
  /** True if the folder was moved or deleted. */
  missing: boolean;
  /** True if another Easel has it open, so its folder has to stay. */
  isOpen?: boolean;
  /** The app icon of its game settings as a `data:` address, if it has one. */
  icon?: string;
  /** What its Scene view showed last, as a `data:` address, if it was open since Easel keeps that. */
  picture?: string;
  /** The newest Easel that had it open, if it notes one, and whether that is newer than this one. */
  easel?: { version: string; isNewer: boolean };
}

/** A file scripts can load at runtime. */
export interface ProjectAsset {
  /** Path below the project's `public` folder, which is also its URL at runtime. */
  path: string;
  /** PlayCanvas asset type, e.g. `texture`. */
  type: string;
}

/** A text file of a project. */
export interface ProjectFile {
  path: string;
  contents: string;
}

export function isProjectFile(value: unknown): value is ProjectFile {
  const { path, contents } = asRecord(value);
  return typeof path === 'string' && typeof contents === 'string';
}

/** What the editor shows about a file without reading it. */
export interface FileInfo {
  /** Relative to the project, with forward slashes. */
  path: string;
  /** In bytes. */
  size: number;
  /** When it was last changed, in milliseconds since 1970. */
  modified: number;
}

/** Prefabs are saved as `Name.prefab.json`. */
export const PREFAB_FILE_EXTENSION = 'prefab.json';

/** The folder the game can load files from. It is the `Assets` folder of the Project panel. */
export const PUBLIC_FOLDER = 'public/';

/** Virtual subtree shared by the Project panel and game URLs. */
export const PACKAGES_FOLDER = '__packages';

export function isInPackages(path: string): boolean {
  return path === PACKAGES_FOLDER || path.startsWith(PACKAGES_FOLDER + '/');
}

export function isPackageAsset(path: string): boolean {
  return isInPackages(path) && path.split('/')[2] === 'assets';
}

/** The file with the tags of assets, relative to the project. The Project panel does not list it. */
export const ASSET_TAGS_PATH = PUBLIC_FOLDER + ASSET_TAGS_FILE;

/** The file with the settings of images, like {@link ASSET_TAGS_PATH}. */
export const TEXTURE_SETTINGS_PATH = PUBLIC_FOLDER + TEXTURE_SETTINGS_FILE;

/** The file with the settings of fonts, like {@link ASSET_TAGS_PATH}. */
export const FONT_SETTINGS_PATH = PUBLIC_FOLDER + FONT_SETTINGS_FILE;

/** The file with the events of animation clips, like {@link ASSET_TAGS_PATH}. */
export const ANIM_EVENTS_PATH = PUBLIC_FOLDER + ANIM_EVENTS_FILE;

/**
 * The folder for scripts, as a path like those of assets. The Project panel shows it in `Assets`,
 * like any other folder there. On disk it is next to `public`, because scripts are source code that
 * has to be built, while the game loads the other assets as they are.
 */
export const SCRIPTS_FOLDER = '../src/scripts';

/** True for the folder with scripts and everything in it. */
export function isInScripts(path: string): boolean {
  return path === SCRIPTS_FOLDER || path.startsWith(`${SCRIPTS_FOLDER}/`);
}

/** Makes the path of an asset or script, which is relative to `public`, relative to the project. */
export function toProjectPath(path: string): string {
  return isInScripts(path) ? path.slice('../'.length) : PUBLIC_FOLDER + path;
}

/** The reverse of {@link toProjectPath}. Null for what is not among the assets and scripts. */
export function toAssetPath(projectPath: string): string | null {
  if (projectPath.startsWith(PUBLIC_FOLDER)) return projectPath.slice(PUBLIC_FOLDER.length);
  const path = `../${projectPath}`;
  return isInScripts(path) ? path : null;
}

/** What the editor found in a project's folder. */
export interface ProjectContents {
  packages?: LocalPackage[];
  gameSettings?: GameSettings;
  scripts: ScriptInfo[];
  assets: ProjectAsset[];
  /** Folders below `public` and the one for scripts, as paths like those of assets. */
  folders: string[];
  /** Prefab files, with paths like those of assets. */
  prefabs: ProjectFile[];
  /**
   * Every file below `public` and in the folder for scripts, whatever it is, and the files that
   * other scripts are in.
   */
  files: FileInfo[];
  /** Tags of assets, from `public/asset-tags.json`. Left out when no asset has tags. */
  assetTags?: AssetTags;
  /** Editable documents, with paths like those of assets. Left out if there are none. */
  documents?: ProjectFile[];
  /** Settings of images, from `public/texture-settings.json`. Left out when all have the defaults. */
  textureSettings?: TextureSettingsByPath;
  /** Settings of fonts, from `public/font-settings.json`. Left out when all have the defaults. */
  fontSettings?: FontSettingsByPath;
  /** Events in clips, from `public/anim-events.json`. Left out when no clip has any. */
  animEvents?: AnimEventsByPath;
  /** The meshes of the project. Left out if there are none. */
  meshes?: MeshInfo[];
  /** Models that were saved again, whose files were updated. Left out if there are none. */
  updatedModels?: ModelUpdate[];
  /** Messages for the user, such as syntax errors in scripts. */
  problems: string[];
}

/** The files of a model were brought up to date. */
export interface ModelUpdate {
  /** The name of the model. */
  name: string;
  /** The path of its prefab like those of assets, or null if that is the same as before. */
  prefab: string | null;
  /** What of the model could not be kept, for the user. */
  warnings: string[];
}

// --- Changing files ----------------------------------------------------------------------------

/** Moves or renames a file or folder. Both are paths like those of assets. */
export interface FileMove {
  from: string;
  to: string;
}

/** The result of creating, moving or deleting files. */
export interface FileChange {
  /** What is in the project now. */
  contents: ProjectContents;
  /** The moves that were made. */
  moved: FileMove[];
  /** Why not everything was done, for the user. Null if it was. */
  problem: string | null;
}

/** A file of any kind to write. */
export interface AssetFile {
  /** Below `public`. */
  path: string;
  contents: string | Uint8Array;
}

/** The result of writing several files. */
export interface AssetsWritten extends FileChange {
  /** Why each of them was not written, for the user, in the order of the files. Null if it was. */
  problems: (string | null)[];
}

/** The result of bringing files into the project from elsewhere on the computer. */
export interface ImportResult extends FileChange {
  /** The files and folders that were added, not what is in those folders. Paths like of assets. */
  added: string[];
  /** What of the files could not be kept, for the user. */
  warnings: string[];
}

/** The result of copying entries within the project, with paths like those of assets. */
export interface CopyResult extends FileChange {
  added: string[];
}

/** Where a path is after some moves, which can be of a folder it is in. */
export function movedPath(path: string, moves: readonly FileMove[]): string {
  for (const { from, to } of moves) {
    if (path === from) return to;
    if (path.startsWith(`${from}/`)) return to + path.slice(from.length);
  }
  return path;
}

/** The files that some moves give another path, from their old to their new path. */
export function movedFiles(
  files: readonly string[],
  moves: readonly FileMove[],
): Map<string, string> {
  const all = files.map((path) => [path, movedPath(path, moves)] as const);
  return new Map(all.filter(([from, to]) => from !== to));
}

/** Says what is wrong with the name for a file or folder, on any system. Null if it is fine. */
export function fileNameProblem(name: string): string | null {
  if (name.trim() === '') return 'A name cannot be empty.';
  if (/[<>:"/\\|?*\p{Cc}]/u.test(name)) {
    return 'A name cannot contain any of these characters: < > : " / \\ | ? *';
  }
  if (name.startsWith('.')) return 'A name cannot start with a dot, because such files are hidden.';
  if (/[. ]$/.test(name)) return 'A name cannot end with a dot or a space.';
  if (/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name))
    return `Windows does not allow the name ${name}.`;
  return null;
}
