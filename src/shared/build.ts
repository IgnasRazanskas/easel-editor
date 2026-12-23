/** Types of Build Game, which makes a finished web build of a project. */

export type BuildFormat = 'folder' | 'zip';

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
}

/** What the Build Game dialog starts with. */
export interface BuildState {
  /** All scenes of the project, relative to it. */
  scenes: string[];
  /** Those that were left out of the last build. New scenes are included. */
  excludedScenes: string[];
  startScene: string | null;
  format: BuildFormat;
  /** Where builds go unless the user chose somewhere else. */
  destinations: Record<BuildFormat, string>;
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
}

export interface UnusedAssets {
  /** Paths below `public`. Those of linked packages start with `__packages/`. */
  files: string[];
  bytes: number;
}
