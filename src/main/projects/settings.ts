import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isVersion, type BuildFormat, type SavedStep } from '../../shared/build';
import { movedPath, toAssetPath, toProjectPath, type FileMove } from '../../shared/project';
import { asRecord, isRecord } from '../../shared/records';
import { parseProjectEasel, PROJECT_FORMAT, type ProjectEasel } from './easel-version';
import { readJson, writeJson } from './json-file';

/** The folder in a project for what Easel itself remembers about it. The game never uses it. */
export const SETTINGS_FOLDER = '.easel';

/** Settings that everyone who works on the project shares, so they belong in version control. */
export const PROJECT_SETTINGS_FILE = `${SETTINGS_FOLDER}/project.json`;

/**
 * What packages put into the project, by package and path, to tell later whether someone changed it.
 * Shared like the files themselves.
 */
export const INSTALLED_FILE = `${SETTINGS_FOLDER}/installed.json`;

/** How one user left the editor. {@link IGNORE_FILE} keeps it out of version control. */
export const USER_SETTINGS_FILE = `${SETTINGS_FOLDER}/user.json`;

/** In the folder itself, so the `.gitignore` of a project does not have to know about Easel. */
const IGNORE_FILE = `${SETTINGS_FOLDER}/.gitignore`;
const IGNORED = `# How each user left the editor. project.json is shared, so commit that one.
/user.json
*.tmp
`;

/** The view changes many times a second while the camera moves. */
const SAVE_DELAY_MS = 1000;

export interface SharedSettings {
  /** Scene that opens for who has not opened the project before. Relative to the project. */
  startScene?: string;
}

/** The choices of the last build of the game, also shared, under `build`. */
export interface BuildSettings {
  /** Scenes left out, relative to the project. New scenes are not, so they are built. */
  excludedScenes: string[];
  /** Scene the built game starts with, relative to the project. */
  startScene?: string;
  format: BuildFormat;
  /** Whether the files are made small, which is the default. */
  minify?: boolean;
  /** The version of the last build that succeeded. */
  version?: string;
  /** The choices for the steps of packages, by their keys. */
  steps?: Record<string, SavedStep>;
}

/** Reads and writes the settings in the folder of a project: the shared ones, and the user's. */
export class ProjectSettings {
  private unsaved: object | null = null;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly root: string) {}

  readShared(): SharedSettings {
    const { startScene } = this.readSharedFile();
    return typeof startScene === 'string' ? { startScene } : {};
  }

  /** The Easel that had the project open last. Null if none noted it. */
  readEasel(): ProjectEasel | null {
    return parseProjectEasel(asRecord(this.readSharedFile().easel));
  }

  /**
   * Notes that this version of Easel has the project open, also in place of a newer one: the user
   * was asked about that before the project opened, and should not be asked every time.
   */
  noteEasel(version: string): void {
    const file = join(this.root, PROJECT_SETTINGS_FILE);
    // A damaged file, such as one with a conflict of Git, can still be repaired by hand.
    if (existsSync(file) && !isRecord(readJson(file))) return;
    const { easel, ...others } = this.readSharedFile();
    const saved = this.readEasel();
    // The format never goes down, as it tells whether the files can be read at all.
    const next: ProjectEasel = {
      version,
      format: Math.max(saved?.format ?? 1, PROJECT_FORMAT),
    };
    if (saved?.version === next.version && saved.format === next.format) return;
    const data = { easel: { ...asRecord(easel), ...next }, ...others };
    this.write(PROJECT_SETTINGS_FILE, data);
  }

  readBuild(): BuildSettings {
    const { build } = this.readSharedFile();
    const { excludedScenes, startScene, format, minify, version, steps } = asRecord(build);
    const saved = Object.entries(asRecord(steps)).map(([key, step]) => {
      const { isOn, options } = asRecord(step);
      return [key, { isOn: isOn === true, options: asRecord(options) }] as const;
    });
    return {
      excludedScenes: Array.isArray(excludedScenes)
        ? excludedScenes.filter((scene) => typeof scene === 'string')
        : [],
      ...(typeof startScene === 'string' ? { startScene } : {}),
      format: format === 'zip' || format === 'windows' ? format : 'folder',
      ...(typeof minify === 'boolean' ? { minify } : {}),
      ...(typeof version === 'string' && isVersion(version) ? { version } : {}),
      ...(saved.length > 0 ? { steps: Object.fromEntries(saved) } : {}),
    };
  }

  /** Remembers choices of a build. A project that cannot be written to can do without. */
  setBuild(build: Partial<BuildSettings>): void {
    const data = this.readSharedFile();
    const previous = isRecord(data.build) ? data.build : {};
    this.write(PROJECT_SETTINGS_FILE, { ...data, build: { ...previous, ...build } });
  }

  /**
   * Follows the scenes named in the shared settings when they are moved. Paths of moves are like
   * those of assets.
   */
  followMoves(moves: readonly FileMove[]): void {
    const follow = (scene: unknown): unknown => {
      const path = typeof scene === 'string' ? toAssetPath(scene) : null;
      return path === null ? scene : toProjectPath(movedPath(path, moves));
    };
    const data = this.readSharedFile();
    // Keep what else is in there, which can be from a newer version of Easel.
    const next = { ...data };
    if (next.startScene !== undefined) next.startScene = follow(next.startScene);
    if (isRecord(next.build)) {
      const build = { ...next.build };
      if (build.startScene !== undefined) build.startScene = follow(build.startScene);
      if (Array.isArray(build.excludedScenes)) {
        build.excludedScenes = build.excludedScenes.map(follow);
      }
      next.build = build;
    }
    if (JSON.stringify(next) !== JSON.stringify(data)) this.write(PROJECT_SETTINGS_FILE, next);
  }

  /**
   * Sets the scene that opens for who has not opened the project before, relative to the project.
   * Null takes it out of the file, so the default is used. Throws if the file cannot be written.
   */
  setStartScene(path: string | null): void {
    const next: Record<string, unknown> = { ...this.readSharedFile(), startScene: path };
    if (path === null) delete next.startScene;
    this.writeFile(PROJECT_SETTINGS_FILE, next);
  }

  /** The files that a package put into the project, with a code for the contents of each. */
  readInstalled(packageName: string): Record<string, string> {
    const packages = asRecord(asRecord(readJson(join(this.root, INSTALLED_FILE)))['packages']);
    const files = Object.entries(asRecord(packages[packageName]));
    return Object.fromEntries(files.filter((file): file is [string, string] => isText(file[1])));
  }

  /** Remembers them. A project that cannot be written to has none that are new. */
  setInstalled(packageName: string, files: Readonly<Record<string, string>>): void {
    const packages = asRecord(asRecord(readJson(join(this.root, INSTALLED_FILE)))['packages']);
    if (JSON.stringify(packages[packageName] ?? {}) === JSON.stringify(files)) return;
    // In order, so that Git shows only what changed.
    const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
    this.write(INSTALLED_FILE, { version: 1, packages: { ...packages, [packageName]: sorted } });
  }

  /**
   * What was saved by {@link saveUser}, the `playSplit` of {@link savePlaySplit} and the
   * `skippedEngine` of {@link skipEngine}. The editor knows what it means, and checks it.
   */
  readUser(): unknown {
    return this.unsaved ?? readJson(join(this.root, USER_SETTINGS_FILE));
  }

  /** Writes the settings of the user soon, or when {@link flush} is called. */
  saveUser(settings: object): void {
    // The editor does not know these, which others save here, so they must not be lost.
    const { playSplit, skippedEngine } = this.readUserRecord();
    this.queueUser({
      ...settings,
      ...(playSplit === undefined ? {} : { playSplit }),
      ...(skippedEngine === undefined ? {} : { skippedEngine }),
    });
  }

  /** The PlayCanvas of Easel that the user does not want to be asked about again. */
  readSkippedEngine(): string | null {
    const { skippedEngine } = this.readUserRecord();
    return typeof skippedEngine === 'string' ? skippedEngine : null;
  }

  /** Remembers not to ask about this version of PlayCanvas again. */
  skipEngine(version: string): void {
    this.queueUser({ ...this.readUserRecord(), skippedEngine: version });
  }

  /** The share of a Play window with two games that the left one gets, `0.1` to `0.9`. */
  readPlaySplit(): number {
    const { playSplit } = this.readUserRecord();
    return typeof playSplit === 'number' && Number.isFinite(playSplit)
      ? Math.max(0.1, Math.min(0.9, playSplit))
      : 0.5;
  }

  /** Remembers the split for the next Play window, along with the other settings of the user. */
  savePlaySplit(ratio: number): void {
    this.queueUser({ ...this.readUserRecord(), playSplit: ratio });
  }

  private readUserRecord(): Record<string, unknown> {
    const data = this.readUser();
    return isRecord(data) ? data : {};
  }

  private queueUser(settings: object): void {
    this.unsaved = settings;
    this.timer ??= setTimeout(() => this.flush(), SAVE_DELAY_MS);
  }

  /** Writes what was not written yet. Call before the project is closed. */
  flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const settings = this.unsaved;
    this.unsaved = null;
    if (settings) this.write(USER_SETTINGS_FILE, settings);
  }

  private readSharedFile(): Record<string, unknown> {
    const data = readJson(join(this.root, PROJECT_SETTINGS_FILE));
    return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
  }

  /** A project that cannot be written to, or is gone, can do without: losing a view is no error. */
  private write(file: string, data: object): void {
    try {
      this.writeFile(file, data);
    } catch (error) {
      console.error('The settings of the project could not be saved', error);
    }
  }

  private writeFile(file: string, data: object): void {
    const folder = join(this.root, SETTINGS_FOLDER);
    // Not recursive, which would bring back a project that was deleted.
    if (!existsSync(folder)) mkdirSync(folder);
    const ignore = join(this.root, IGNORE_FILE);
    if (!existsSync(ignore)) writeFileSync(ignore, IGNORED, 'utf8');
    writeJson(join(this.root, file), data);
  }
}

function isText(value: unknown): value is string {
  return typeof value === 'string';
}
