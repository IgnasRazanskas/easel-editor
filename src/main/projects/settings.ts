import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { movedPath, toAssetPath, toProjectPath, type FileMove } from '../../shared/project';
import { readJson, writeJson } from './json-file';

/** The folder in a project for what Easel itself remembers about it. The game never uses it. */
export const SETTINGS_FOLDER = '.easel';

/** Settings that everyone who works on the project shares, so they belong in version control. */
export const PROJECT_SETTINGS_FILE = `${SETTINGS_FOLDER}/project.json`;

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

/** Reads and writes the settings in the folder of a project: the shared ones, and the user's. */
export class ProjectSettings {
  private unsaved: object | null = null;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly root: string) {}

  readShared(): SharedSettings {
    const { startScene } = this.readSharedFile();
    return typeof startScene === 'string' ? { startScene } : {};
  }

  /** Follows the start scene when it is moved. Paths of moves are like those of assets. */
  followMoves(moves: readonly FileMove[]): void {
    const { startScene } = this.readShared();
    const path = startScene === undefined ? null : toAssetPath(startScene);
    if (path === null) return;
    const next = toProjectPath(movedPath(path, moves));
    if (next === startScene) return;
    // Keep what else is in there, which can be from a newer version of Easel.
    this.write(PROJECT_SETTINGS_FILE, { ...this.readSharedFile(), startScene: next });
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

  /** What was saved by {@link saveUser}. The editor knows what it means, and checks it. */
  readUser(): unknown {
    return this.unsaved ?? readJson(join(this.root, USER_SETTINGS_FILE));
  }

  /** Writes the settings of the user soon, or when {@link flush} is called. */
  saveUser(settings: object): void {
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
