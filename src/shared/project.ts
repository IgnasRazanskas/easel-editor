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

/** The folder the game can load files from. The Project panel shows what is in it. */
export const PUBLIC_FOLDER = 'public/';

/** What the editor found in a project's folder. */
export interface ProjectContents {
  scripts: ScriptInfo[];
  assets: ProjectAsset[];
  /** Folders below `public`, as paths like those of assets. */
  folders: string[];
  /** Prefab files, with paths like those of assets. */
  prefabs: ProjectFile[];
  /** Every file below `public`, whatever it is, and the files that scripts are in. */
  files: FileInfo[];
  /** Messages for the user, such as syntax errors in scripts. */
  problems: string[];
}

// --- Changing files ----------------------------------------------------------------------------

/** Moves or renames a file or folder. Both paths are below `public`. */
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
