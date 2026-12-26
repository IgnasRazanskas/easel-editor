/** Types of Build Game, which makes a finished game of a project: a web build or a desktop app. */

/** A folder or zip file for a web server, or a folder with a desktop app for Windows. */
export type BuildFormat = 'folder' | 'zip' | 'windows';

/** The systems that games become desktop apps for. */
export type AppSystem = Extract<BuildFormat, 'windows'>;

/** The system of a format. Null for a web build. */
export function appSystem(format: BuildFormat): AppSystem | null {
  return format === 'windows' ? format : null;
}

/** Paths to build to for each format, relative to the project or absolute. */
export type BuildDestinations = Record<BuildFormat, string>;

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

/** The values that the user chose for a step, by the names of its options. */
export type StepValues = Record<string, string | number | boolean>;

/** The choices for a step of a package, as the project remembers them for the next build. */
export interface SavedStep {
  isOn: boolean;
  /** Can be from another version of the package, with other options. */
  options: Record<string, unknown>;
}

/** A step that a package adds to a build. */
export interface BuildStepChoice {
  /** The package, a slash and its own name for the step. */
  key: string;
  title: string;
  isOn: boolean;
  options: StepValues;
  /** The folder to fill. Null if what it makes becomes part of the game. */
  destination: string | null;
  /** Set for a step that is only for desktop apps, which get what it makes next to the game. */
  app: AppPart | null;
}

/** What a step adds to a desktop app. */
export interface AppPart {
  /**
   * A program that runs hidden while the game does, in the folder that the step made and without `.exe`.
   * Null for files only.
   */
  program: string | null;
  /** `{port}` in them becomes a free port, and `{origin}` the address of the page of the game. */
  args: string[];
}

/** What a step can read: the game that was built, or what it made itself. */
export type StepFolder = 'game' | 'output';

/** Asks the window to run a step. */
export interface BuildStepCall {
  /** Of this call. */
  id: string;
  /** Of the step. */
  key: string;
  /** Before anything is built, or once the game is. */
  phase: 'prepare' | 'run';
  /** Whether the user wants it. One that is off only says which files the game needs. */
  isOn: boolean;
  version: string;
  minify: boolean;
  /** Relative to the project, like {@link startScene}. */
  scenes: string[];
  startScene: string | null;
  options: StepValues;
  /** The system that the game becomes an app for. Null for a web build. */
  system: AppSystem | null;
  /** The folder with the game that was built. Null before that. */
  game: string | null;
  /** The empty folder for what the step makes. Null before the game is built. */
  output: string | null;
}

/** How a step went. */
export type BuildStepAnswer =
  | {
      /** Texts that name files which the game needs. */
      needed: string[];
      /** What did not work, though the build goes on. */
      warnings: string[];
      /** A few words about what it made. Empty without any. */
      details: string;
    }
  | { error: string };

/** What a step made. */
export interface StepResult {
  key: string;
  title: string;
  /** The folder that was filled, as an absolute path. Null if it is part of the game. */
  path: string | null;
  files: number;
  bytes: number;
  /** A few words about it. Empty to tell the number of files. */
  details: string;
  warnings: string[];
}

/** What a step made in a folder of its own or for a desktop app, as it is kept. */
export type StoredStep = Pick<StepResult, 'key' | 'title' | 'files' | 'bytes' | 'details'>;

/** A build that is kept in the project. */
export interface StoredBuild {
  version: string;
  /** When it was built, in milliseconds. */
  date: number;
  minified: boolean;
  /** The scenes in it, as paths below `public`. */
  scenes: string[];
  startScene: string | null;
  /** The web build, which is also in a desktop app. Null if its folder was deleted. */
  game: { files: number; bytes: number } | null;
  /** What steps of packages made, apart from what is part of the web build. */
  steps: StoredStep[];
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
  /** Whether to make the files small, without comments, or to keep the code readable. */
  minify: boolean;
  /** Those of all packages, also those that are off, to remember them. */
  steps: BuildStepChoice[];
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
  /** What this computer can make. */
  formats: BuildFormat[];
  /** Whether the last build was minified. True before the first one. */
  minify: boolean;
  /** Where builds go unless the user chose somewhere else. */
  destinations: BuildDestinations;
  /** The choices of the last build for the steps of packages, by their keys. */
  steps: Record<string, SavedStep>;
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
  /** How many files the game has. A desktop app also has those of the browser that it runs in. */
  files: number;
  /** Size of the folder or the zip file. */
  bytes: number;
  /** What was left out because the game does not use it, apart from scenes. */
  unused: UnusedAssets;
  /** What the steps of packages made. */
  steps: StepResult[];
}

export interface UnusedAssets {
  /** Paths below `public`. Those of linked packages start with `__packages/`. */
  files: string[];
  bytes: number;
}
