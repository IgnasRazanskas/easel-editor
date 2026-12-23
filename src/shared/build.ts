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

export interface BuildOptions {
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

export interface BuildResult {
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
