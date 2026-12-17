import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  assetTagsToJson,
  moveAssetTags,
  pruneAssetTags,
  type AssetTags,
} from '../../shared/asset-tags';
import { SCENE_FILE_EXTENSION } from '../../shared/ipc';
import {
  ASSET_TAGS_PATH,
  movedFiles,
  PREFAB_FILE_EXTENSION,
  PUBLIC_FOLDER,
  toAssetPath,
  type FileChange,
  type FileMove,
  type ProjectContents,
  type ProjectFile,
  type ProjectInfo,
} from '../../shared/project';
import {
  createFolder,
  createScene,
  createScript,
  moveFiles,
  trashFiles,
  updateReferences,
} from './file-changes';
import { resolveInside } from './paths';
import { ProjectScanner } from './scanner';
import { ProjectSettings } from './settings';

/** The only files the editor writes. */
const WRITABLE = [PREFAB_FILE_EXTENSION, SCENE_FILE_EXTENSION];

/** The project that is open in the editor, and what was last found in its folder. */
export class ProjectSession {
  readonly settings: ProjectSettings;
  private readonly scanner: ProjectScanner;
  private latest: Promise<ProjectContents>;

  constructor(readonly project: ProjectInfo) {
    this.settings = new ProjectSettings(project.path);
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

  /**
   * The absolute path of a file or folder of the project, or if it is not on disk, of the closest
   * folder above it that is.
   * @param path Relative to the project. Nothing outside of it can be asked for.
   */
  locate(path: string): string {
    const root = resolve(this.project.path);
    let full = resolveInside(root, path);
    if (full === null) throw new Error(`${path} is not in this project`);
    while (full !== root && !existsSync(full)) full = dirname(full);
    return full;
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
    const file = resolveInside(this.project.path, path);
    const isTagsFile = file !== null && file === resolveInside(this.project.path, ASSET_TAGS_PATH);
    if (file === null || !(isTagsFile || WRITABLE.some((e) => file.endsWith(`.${e}`)))) {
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

  /**
   * Creates a folder, also the ones it is in. Paths here and below are relative to `public`, also
   * those of scripts.
   */
  createFolder(path: string): Promise<FileChange> {
    return this.change(() => createFolder(this.publicFolder, path));
  }

  /** Creates a script from the template. Its path is below the scripts folder, like the others. */
  createScript(path: string): Promise<FileChange> {
    return this.change(() => createScript(this.publicFolder, path));
  }

  /** Creates a scene file with the contents the editor made. Its path is relative to `public`. */
  createScene(path: string, contents: string): Promise<FileChange> {
    return this.change(() => createScene(this.publicFolder, path, contents));
  }

  /**
   * Moves or renames files and folders. Scenes and prefabs whose scripts use one of the files get
   * its new path.
   */
  move(moves: readonly FileMove[]): Promise<FileChange> {
    return this.change(async (moved, before) => {
      try {
        await moveFiles(this.publicFolder, moves, moved);
      } finally {
        // Also when only some of them could be moved.
        await this.followMoves(movedFiles(assetFiles(before), moved));
      }
    });
  }

  /** @param trash Moves something, given as an absolute path, to the system's trash. */
  delete(paths: readonly string[], trash: (path: string) => Promise<void>): Promise<FileChange> {
    return this.change(() => trashFiles(this.publicFolder, paths, trash));
  }

  /** How many files are in these files and folders, which count as one themselves if a file. */
  async countFiles(paths: readonly string[]): Promise<number> {
    const isIn = (file: string): boolean =>
      paths.some((path) => file === path || file.startsWith(`${path}/`));
    return assetFiles(await this.contents()).filter(isIn).length;
  }

  private get publicFolder(): string {
    return join(this.project.path, PUBLIC_FOLDER);
  }

  /** Changes files in turn with scans, like {@link write}, and then scans the folder again. */
  private async change(
    action: (moved: FileMove[], before: ProjectContents) => Promise<void>,
  ): Promise<FileChange> {
    const moved: FileMove[] = [];
    let problem: string | null = null;
    const next = this.latest.then(async (before) => {
      try {
        await action(moved, before);
      } catch (error) {
        problem = (error as Error).message;
      }
      return this.forgetDeletedTags(await this.scan());
    });
    this.latest = next;
    return { contents: await next, moved, problem };
  }

  private async followMoves(files: ReadonlyMap<string, string>): Promise<void> {
    if (files.size === 0) return;
    const tags = await this.scanner.readAssetTags();
    if (Object.keys(tags).some((path) => files.has(path))) {
      await this.writeAssetTags(moveAssetTags(tags, files));
    }
    for (const { path, contents } of await this.scanner.readScenesAndPrefabs()) {
      const updated = updateReferences(contents, files);
      if (updated !== null) await writeFile(join(this.project.path, path), updated, 'utf8');
    }
  }

  private async writeAssetTags(tags: AssetTags): Promise<void> {
    const file = join(this.project.path, ASSET_TAGS_PATH);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, assetTagsToJson(tags), 'utf8');
  }

  /** Assets that were deleted take their tags with them. */
  private async forgetDeletedTags(contents: ProjectContents): Promise<ProjectContents> {
    const { assetTags } = contents;
    if (!assetTags) return contents;
    const existing = new Set(assetFiles(contents));
    const kept = pruneAssetTags(assetTags, (path) => existing.has(path));
    if (Object.keys(kept).length === Object.keys(assetTags).length) return contents;
    try {
      await this.writeAssetTags(kept);
    } catch {
      return contents; // the tags of files that are gone are harmless
    }
    const next: ProjectContents = { ...contents };
    delete next.assetTags;
    if (Object.keys(kept).length > 0) next.assetTags = kept;
    return next;
  }

  private async scan(): Promise<ProjectContents> {
    try {
      return await this.scanner.scan();
    } catch (error) {
      const problem = `Could not read the project: ${(error as Error).message}`;
      return { scripts: [], assets: [], folders: [], prefabs: [], files: [], problems: [problem] };
    }
  }
}

/** The files that can be changed here, with paths relative to `public`. */
function assetFiles({ files }: ProjectContents): string[] {
  return files.flatMap(({ path }) => toAssetPath(path) ?? []);
}
