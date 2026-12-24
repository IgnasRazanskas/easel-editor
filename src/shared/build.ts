/** Types of Build Game, which makes a finished web build of a project. */

export type BuildFormat = 'folder' | 'zip';

/** Paths to build to, relative to the project or absolute: of each format, and of the server. */
export type BuildDestinations = Record<BuildFormat | 'server', string>;

/**
 * Set by a build to the scene to start with, as a path below `public`. A game reads it from
 * `import.meta.env`, and starts with a scene of its own choice without it.
 */
export const START_SCENE_VARIABLE = 'VITE_EASEL_START_SCENE';

/** A file in every folder that was built. Only such a folder is built into again. */
export const BUILD_MARKER = 'easel-build.json';

/** The part of a version that a build counts up. Those after it start at 0 again. */
export type VersionPart = 'major' | 'minor' | 'patch';

/** True for a version like `1.4.0`: major, minor and patch. */
export function isVersion(text: string): boolean {
  return /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/.test(text);
}

/**
 * The version of the next build.
 * @param last The version of the last build. Null before the first one.
 * @param taken Versions of builds that are kept, which are skipped.
 */
export function nextVersion(
  last: string | null,
  part: VersionPart,
  taken: readonly string[],
): string {
  let [major = 0, minor = 0, patch = 0] = (last ?? '0.0.0').split('.').map(Number);
  let version: string;
  do {
    if (part === 'major') [major, minor, patch] = [major + 1, 0, 0];
    else if (part === 'minor') [minor, patch] = [minor + 1, 0];
    else patch++;
    version = `${major}.${minor}.${patch}`;
  } while (taken.includes(version));
  return version;
}

/** A build that is kept in the project. */
export interface StoredBuild {
  version: string;
  /** When it was built, in milliseconds. */
  date: number;
  minified: boolean;
  /** The scenes in it, as paths below `public`. */
  scenes: string[];
  startScene: string | null;
  /** The web build. Null if its folder was deleted. */
  game: { files: number; bytes: number } | null;
  /** The multiplayer server. Null if it was not built. */
  server: { bytes: number; systems: string[] } | null;
}

export interface BuildOptions {
  /** See {@link isVersion}. */
  version: string;
  /** Whether to replace the build that is kept with this version. Without it, that is an error. */
  overwrite: boolean;
  /** Scenes to include, relative to the project, e.g. `public/scenes/Main.scene.json`. */
  scenes: string[];
  /** One of {@link scenes}. Null only for a project without scenes. */
  startScene: string | null;
  format: BuildFormat;
  /** The folder or zip file to make, relative to the project or absolute. */
  destination: string;
  /** The folder to make with the multiplayer server. Null to build only the game. */
  server: { destination: string } | null;
  /** Whether to make the files small, without comments, or to keep the code readable. */
  minify: boolean;
}

/** What the Build Game dialog starts with. */
export interface BuildState {
  /** The version of the last build. Null before the first one. */
  lastVersion: string | null;
  /** The builds that are kept, the newest first. */
  builds: StoredBuild[];
  /** All scenes of the project, relative to it. */
  scenes: string[];
  /** Those that were left out of the last build. New scenes are included. */
  excludedScenes: string[];
  startScene: string | null;
  format: BuildFormat;
  /** Whether the last build was minified. True before the first one. */
  minify: boolean;
  /** The multiplayer server of the project. Null if it has none. */
  server: {
    /** Whether the last build had it. True before the first one. */
    isIncluded: boolean;
    /** The systems that it is built for. */
    systems: string[];
  } | null;
  /** Where builds go unless the user chose somewhere else. */
  destinations: BuildDestinations;
}

/** What a build that is running does now. */
export interface BuildProgress {
  /** Such as `Building the game`. */
  title: string;
  /** More about it. Can be empty. */
  message: string;
  /** How much of that is done, from 0 to 1. Null if nobody knows. */
  part: number | null;
  /** False once it replaces the last build, which it finishes then. */
  canCancel: boolean;
}

export interface BuildResult {
  /** What is kept of it. */
  stored: StoredBuild;
  /** The folder or zip file that was made, as an absolute path. */
  path: string;
  /** How many files the game has. */
  files: number;
  /** Size of the folder or the zip file. */
  bytes: number;
  /** What was left out because the game does not use it, apart from scenes. */
  unused: UnusedAssets;
  /** The folder with the multiplayer server, as an absolute path. Null if it was not built. */
  server: {
    path: string;
    bytes: number;
    /** The systems that have a program in there. */
    systems: string[];
    /** Why other systems have none. */
    missing: string[];
  } | null;
}

export interface UnusedAssets {
  /** Paths below `public`. Those of linked packages start with `__packages/`. */
  files: string[];
  bytes: number;
}
