import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { SCENE_FILE_EXTENSION } from '../../shared/ipc';
import {
  PREFAB_FILE_EXTENSION,
  type ProjectContents,
  type ProjectFile,
  type ProjectInfo,
} from '../../shared/project';
import { ProjectScanner } from './scanner';

/** The only files the editor writes. */
const WRITABLE = [PREFAB_FILE_EXTENSION, SCENE_FILE_EXTENSION];

/** The project that is open in the editor, and what was last found in its folder. */
export class ProjectSession {
  private readonly scanner: ProjectScanner;
  private latest: Promise<ProjectContents>;

  constructor(readonly project: ProjectInfo) {
    this.scanner = new ProjectScanner(project.path);
    this.latest = this.scan();
  }

  contents(): Promise<ProjectContents> {
    return this.latest;
  }

  /** Scans the folder again. Resolves to the new contents, or to null if nothing changed. */
  async refresh(): Promise<ProjectContents | null> {
    const previous = this.latest;
    // Wait for a scan that is still running, so scans never overlap.
    const next = previous.then(() => this.scan());
    this.latest = next;
    const contents = await next;
    const isSame = JSON.stringify(await previous) === JSON.stringify(contents);
    return isSame ? null : contents;
  }

  /** Where scene dialogs start: files in `public` can be loaded by the game. */
  get sceneFolder(): string {
    const folders = ['public/scenes', 'public'].map((folder) => join(this.project.path, folder));
    return folders.find((folder) => existsSync(folder)) ?? this.project.path;
  }

  /** Scenes of the project that have prefabs in them, with paths relative to the project. */
  readScenesWithPrefabs(): Promise<ProjectFile[]> {
    return this.scanner.readScenesWithPrefabs();
  }

  /**
   * Writes a prefab or scene of the project, creating its folder if needed.
   * @param path Relative to the project.
   */
  async write({ path, contents }: ProjectFile): Promise<void> {
    const file = resolve(this.project.path, path);
    const inside = relative(this.project.path, file);
    const isInside = !inside.startsWith('..') && !isAbsolute(inside);
    if (!isInside || !WRITABLE.some((extension) => file.endsWith(`.${extension}`))) {
      throw new Error(`${path} is not a prefab or scene of this project`);
    }
    // Take turns with scans, so none of them reads half a file. One that is still running reports
    // to the editor before this is done, which tells the editor that its result is out of date.
    const previous = this.latest;
    const written = previous.then(async () => {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, contents, 'utf8');
    });
    this.latest = written.then(
      () => previous,
      () => previous,
    );
    await written;
  }

  private async scan(): Promise<ProjectContents> {
    try {
      return await this.scanner.scan();
    } catch (error) {
      const problem = `Could not read the project: ${(error as Error).message}`;
      return { scripts: [], assets: [], folders: [], prefabs: [], problems: [problem] };
    }
  }
}
