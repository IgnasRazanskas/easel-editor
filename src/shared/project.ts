import type { ScriptInfo } from './scripts';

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

/** Prefabs are saved as `Name.prefab.json`. */
export const PREFAB_FILE_EXTENSION = 'prefab.json';

/** What the editor found in a project's folder. */
export interface ProjectContents {
  scripts: ScriptInfo[];
  assets: ProjectAsset[];
  /** Folders below `public`, as paths like those of assets. */
  folders: string[];
  /** Prefab files, with paths like those of assets. */
  prefabs: ProjectFile[];
  /** Messages for the user, such as syntax errors in scripts. */
  problems: string[];
}
