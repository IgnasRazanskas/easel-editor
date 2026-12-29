import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  animEventsToJson,
  moveAnimEvents,
  pruneAnimEvents,
  type AnimEventsByPath,
} from '../../shared/anim-events';
import { ANIM_GRAPH_FILE_EXTENSION } from '../../shared/anim-graph';
import { SPRITE_FILE_EXTENSION } from '../../shared/sprites';
import {
  assetTagsToJson,
  moveAssetTags,
  pruneAssetTags,
  type AssetTags,
} from '../../shared/asset-tags';
import type { AssetUser, OpenScene } from '../../shared/asset-uses';
import { SCENE_FILE_EXTENSION } from '../../shared/ipc';
import { findAssetUses } from './asset-uses';
import { isMeshPath } from '../../shared/models/model-files';
import { MATERIAL_FILE_EXTENSION } from '../../shared/materials';
import { POST_PROCESSING_FILE_EXTENSION } from '../../shared/post-processing';
import { GAME_SETTINGS_PATH } from '../../shared/game-settings';
import {
  ANIM_EVENTS_PATH,
  ASSET_TAGS_PATH,
  FONT_SETTINGS_PATH,
  isInPackages,
  movedFiles,
  PREFAB_FILE_EXTENSION,
  PUBLIC_FOLDER,
  TEXTURE_SETTINGS_PATH,
  toAssetPath,
  toProjectPath,
  type AssetFile,
  type AssetsWritten,
  type CopyResult,
  type FileChange,
  type FileMove,
  type ImportResult,
  type ModelUpdate,
  type ProjectContents,
  type ProjectFile,
  type ProjectInfo,
} from '../../shared/project';
import {
  fontSettingsToJson,
  moveFontSettings,
  pruneFontSettings,
  type FontSettingsByPath,
} from '../../shared/font-settings';
import { pruneKeys } from '../../shared/records';
import {
  moveTextureSettings,
  pruneTextureSettings,
  textureSettingsToJson,
  type TextureSettingsByPath,
} from '../../shared/texture-settings';
import { Repository } from '../version-control/repository';
import {
  createFile,
  createFolder,
  createScript,
  inside,
  moveFiles,
  trashFiles,
  updateReferences,
  writeAsset,
} from './file-changes';
import { copyFiles } from './copy-files';
import { importFiles } from './import-files';
import { ModelSources } from './model-sources';
import { ensurePackageTypings } from './package-typings';
import type { LocalPackage, NewScriptTemplate } from '../../shared/packages';
import { resolveInside } from './paths';
import { ProjectScanner } from './scanner';
import { ensureScriptTypings } from './script-typings';
import { ProjectSettings } from './settings';

/** The only files the editor writes, apart from {@link WRITABLE_SETTINGS}. */
const WRITABLE = [
  'lightmap.json',
  PREFAB_FILE_EXTENSION,
  SCENE_FILE_EXTENSION,
  MATERIAL_FILE_EXTENSION,
  POST_PROCESSING_FILE_EXTENSION,
  ANIM_GRAPH_FILE_EXTENSION,
  SPRITE_FILE_EXTENSION,
];
const WRITABLE_SETTINGS = [
  ASSET_TAGS_PATH,
  TEXTURE_SETTINGS_PATH,
  FONT_SETTINGS_PATH,
  ANIM_EVENTS_PATH,
  GAME_SETTINGS_PATH,
];

/** The project that is open in the editor, and what was last found in its folder. */
export class ProjectSession {
  readonly settings: ProjectSettings;
  readonly repository: Repository;
  private readonly scanner: ProjectScanner;
  private readonly models: ModelSources;
  /** The models that were updated since the editor was told. */
  private updates: ModelUpdate[] = [];
  /** Whether a model is still being saved by another program, so {@link refresh} is worth it soon. */
  isModelUnfinished = false;
  private latest: Promise<ProjectContents>;

  constructor(readonly project: ProjectInfo) {
    this.settings = new ProjectSettings(project.path);
    this.repository = new Repository(project.path);
    this.scanner = new ProjectScanner(project.path);
    this.models = new ModelSources(project.path, {
      read: () => this.scanner.readTextureSettings(),
      write: (settings) => this.writeTextureSettings(settings),
    });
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
    // Which models were updated is news only once, and their files changed anyway.
    const textOf = (value: ProjectContents): string =>
      JSON.stringify({ ...value, updatedModels: undefined });
    const isSame = !contents.updatedModels && textOf(await previous) === textOf(contents);
    return isSame ? null : contents;
  }

  /** Call when the editor got these contents, so it is told only once about updated models. */
  modelsShown({ updatedModels = [] }: ProjectContents): void {
    this.updates = this.updates.filter((update) => !updatedModels.includes(update));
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
    if (isInPackages(toAssetPath(path) ?? '')) {
      const file = this.scanner.packages.locate(path);
      if (!file) throw new Error(`${path} is not in a linked package`);
      return file;
    }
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
   * Writes a file that is edited in the editor, such as a prefab or material, creating its folder
   * if needed.
   * @param path Relative to the project.
   */
  async write({ path, contents }: ProjectFile): Promise<void> {
    const root = this.project.path;
    const file = resolveInside(root, path);
    const isSettings = WRITABLE_SETTINGS.some((name) => file === resolveInside(root, name));
    if (file === null || !(isSettings || WRITABLE.some((e) => file.endsWith(`.${e}`)))) {
      throw new Error(`${path} is not a file of this project that Easel writes`);
    }
    await this.inTurn(async () => {
      if (isInPackages(toAssetPath(path) ?? '')) {
        const target = this.scanner.packages.writable(path);
        const flag = this.scanner.packages.files.has(path) && existsSync(target) ? 'w' : 'wx';
        await writeFile(target, contents, { flag });
        this.scanner.packages.files.set(path, target);
        return;
      }
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, contents, 'utf8');
    });
  }

  /**
   * Changes files in turn with scans, so none of them reads half a file. One that is still running
   * reports to the editor before this is done, which tells the editor that its result is out of
   * date. Unlike {@link move} and the others, it leaves the references to files alone.
   */
  async inTurn<T>(action: () => Promise<T>): Promise<T> {
    const previous = this.latest;
    const done = previous.then(action);
    this.latest = done.then(
      () => previous,
      () => previous,
    );
    return done;
  }

  /**
   * Creates a folder, also the ones it is in. Paths here and below are relative to `public`, also
   * those of scripts.
   */
  createFolder(path: string): Promise<FileChange> {
    return this.change(() => createFolder(this.publicFolder, path));
  }

  /** Creates a script from a template. Its path is below the scripts folder, like the others. */
  createScript(path: string, from?: NewScriptTemplate): Promise<FileChange> {
    return this.change(() => createScript(this.publicFolder, path, from));
  }

  /** Creates a scene, material or animation graph with the contents the editor made. */
  createFile(path: string, contents: string, atlas?: Uint8Array): Promise<FileChange> {
    return this.change(() => createFile(this.publicFolder, path, contents, atlas));
  }

  /**
   * Writes assets for a package that extends the editor, or replaces them. The others are written
   * also if one cannot be.
   */
  async writeAssets(files: readonly AssetFile[]): Promise<AssetsWritten> {
    const problems: (string | null)[] = [];
    const change = await this.change(async () => {
      for (const { path, contents } of files) {
        const problem = await writeAsset(this.publicFolder, path, contents).then(
          () => null,
          (error: Error) => error.message,
        );
        problems.push(problem);
      }
    });
    return { ...change, problems };
  }

  /**
   * Moves or renames files and folders. Scenes, prefabs, materials and animation graphs that use
   * one of the files get its new path.
   */
  move(moves: readonly FileMove[]): Promise<FileChange> {
    return this.change(async (moved, before) => {
      try {
        await moveFiles(this.publicFolder, moves, moved);
      } finally {
        // Also when only some of them could be moved.
        const files = movedFiles(assetFiles(before), moved);
        await this.followMoves(files);
        await this.models.followMoves(files, moved);
      }
    });
  }

  /** @param trash Moves something, given as an absolute path, to the system's trash. */
  delete(paths: readonly string[], trash: (path: string) => Promise<void>): Promise<FileChange> {
    return this.change(async () => {
      try {
        await trashFiles(this.publicFolder, paths, trash);
      } finally {
        await this.models.forgetDeleted();
      }
    });
  }

  /** Copies entries to a folder, or alongside each original. */
  async copy(paths: readonly string[], folder: string | null): Promise<CopyResult> {
    const copied: FileMove[] = [];
    const change = await this.change(async () => {
      // Pending prefab and settings writes are settled, but may be newer than the last scan.
      const before = await this.scan();
      const files = assetFiles(before);
      const entries = new Set([...files, ...before.folders]);
      const unique = [...new Set(paths)];
      const missing = unique.find((path) => !entries.has(path));
      if (missing !== undefined) throw new Error(`${missing} does not exist anymore.`);
      if (folder !== null && folder !== '' && !before.folders.includes(folder)) {
        throw new Error(`${folder} does not exist anymore.`);
      }
      const outermost = unique.filter((path) => !unique.some((p) => path.startsWith(`${p}/`)));
      try {
        await copyFiles(this.publicFolder, outermost, folder, copied);
      } finally {
        const copies = movedFiles(files, copied);
        const { assetTags = {}, textureSettings = {}, animEvents = {} } = before;
        const { fontSettings = {} } = before;
        if (Object.keys(assetTags).some((path) => copies.has(path))) {
          await this.writeAssetTags({ ...assetTags, ...moveAssetTags(assetTags, copies) });
        }
        if (Object.keys(textureSettings).some((path) => copies.has(path))) {
          await this.writeTextureSettings({
            ...textureSettings,
            ...moveTextureSettings(textureSettings, copies),
          });
        }
        const fonts = pruneKeys(fontSettings, (path) => copies.has(path));
        if (Object.keys(fonts).length > 0) {
          await this.writeFontSettings({ ...fontSettings, ...moveFontSettings(fonts, copies) });
        }
        if (Object.keys(animEvents).some((path) => copies.has(path))) {
          await this.writeAnimEvents({ ...animEvents, ...moveAnimEvents(animEvents, copies) });
        }
      }
    });
    return { ...change, added: copied.map(({ to }) => to) };
  }

  /**
   * Copies files and folders from anywhere on the computer into a folder of the project, and splits
   * the models among them.
   * @param sources Absolute paths.
   */
  async importFiles(sources: readonly string[], folder: string): Promise<ImportResult> {
    const result: Pick<ImportResult, 'added' | 'warnings'> = { added: [], warnings: [] };
    const change = await this.change(async () => {
      const imported = await importFiles(this.publicFolder, sources, folder);
      result.added = imported.added;
      result.warnings = imported.warnings;
      if (Object.keys(imported.textures).length > 0) {
        const before = await this.scanner.readTextureSettings();
        await this.writeTextureSettings({ ...before, ...imported.textures });
      }
      this.models.remember(imported.models);
      if (imported.problems.length > 0) throw new Error(imported.problems.join('\n'));
    });
    return { ...change, ...result };
  }

  /** Splits a model that is in the project already, next to it. @param path Like of assets. */
  splitModel(path: string): Promise<ImportResult> {
    const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    return this.importFiles([inside(this.publicFolder, path)], folder);
  }

  /** How many files are in these files and folders, which count as one themselves if a file. */
  async countFiles(paths: readonly string[]): Promise<number> {
    const isIn = (file: string): boolean =>
      paths.some((path) => file === path || file.startsWith(`${path}/`));
    return assetFiles(await this.contents()).filter(isIn).length;
  }

  /**
   * The files that use what deleting these files and folders would take away. Null if the project
   * could not be searched.
   * @param open The open scene, which may not be saved.
   * @param unsaved The contents of other files that are not saved, by the path below `public`.
   */
  async findAssetUses(
    paths: readonly string[],
    open?: OpenScene,
    unsaved?: ReadonlyMap<string, string>,
  ): Promise<AssetUser[] | null> {
    try {
      const contents = await this.contents();
      const deleted = assetFiles(contents).filter((file) =>
        paths.some((path) => file === path || file.startsWith(`${path}/`)),
      );
      return await findAssetUses(this.project.path, deleted, contents.scripts, open, unsaved);
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  /** Where the assets are, as an absolute path. */
  get publicFolder(): string {
    return join(this.project.path, PUBLIC_FOLDER);
  }

  /** The packages that the project links, as of the last scan. */
  get packages(): readonly LocalPackage[] {
    return this.scanner.packages.packages;
  }

  get packageFiles(): ReadonlyMap<string, string> {
    return this.scanner.packages.files;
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
      const contents = await this.scan();
      try {
        await this.followGameFiles(before, contents, moved);
      } catch (error) {
        problem ??= (error as Error).message;
      }
      return this.forgetDeleted(contents);
    });
    this.latest = next;
    const contents = await next;
    this.modelsShown(contents);
    return { contents, moved, problem };
  }

  private async followMoves(files: ReadonlyMap<string, string>): Promise<void> {
    if (files.size === 0) return;
    const isMoved = (path: string): boolean => files.has(path);
    const tags = await this.scanner.readAssetTags();
    if (Object.keys(tags).some(isMoved)) await this.writeAssetTags(moveAssetTags(tags, files));
    const textures = await this.scanner.readTextureSettings();
    if (Object.keys(textures).some(isMoved)) {
      await this.writeTextureSettings(moveTextureSettings(textures, files));
    }
    const fonts = await this.scanner.readFontSettings();
    const movedFonts = moveFontSettings(fonts, files);
    if (!isDeepStrictEqual(movedFonts, fonts)) await this.writeFontSettings(movedFonts);
    const events = await this.scanner.readAnimEvents();
    if (Object.keys(events).some(isMoved)) {
      await this.writeAnimEvents(moveAnimEvents(events, files));
    }
    const includeLightmaps = [...files.keys()].some(isMeshPath);
    for (const { path, contents } of await this.scanner.readReferringFiles(includeLightmaps)) {
      const updated = updateReferences(contents, files);
      if (updated !== null) await writeFile(join(this.project.path, path), updated, 'utf8');
    }
  }

  /** Only drop paths that disappeared during this operation. An external drive may be offline. */
  private async followGameFiles(
    before: ProjectContents,
    after: ProjectContents,
    moves: FileMove[],
  ): Promise<void> {
    const game = after.gameSettings;
    if (!game) return;
    const old = assetFiles(before);
    const moved = movedFiles(old, moves);
    const deleted = new Set(old.filter((path) => !isInPackages(path)));
    for (const path of assetFiles(after)) deleted.delete(path);
    const follow = (path: string): string => moved.get(path) ?? (deleted.has(path) ? '' : path);
    /** A script by its path in the project, or an address, which stays as it is. */
    const followScript = (path: string): string => {
      const file = toAssetPath(path);
      if (file === null) return path;
      const next = follow(file);
      return next ? toProjectPath(next) : '';
    };
    const updated = {
      ...game,
      icon: follow(game.icon),
      preload: game.preload.map(follow).filter(Boolean),
      loadingScreen: { ...game.loadingScreen, image: follow(game.loadingScreen.image) },
      scriptOrder: game.scriptOrder.map(followScript).filter(Boolean),
      scriptGroups: game.scriptGroups.map(({ before, ...group }) => {
        const next = before && followScript(before);
        const scripts = group.scripts.map(followScript).filter(Boolean);
        return { ...group, scripts, ...(next ? { before: next } : {}) };
      }),
    };
    if (JSON.stringify(game) === JSON.stringify(updated)) return;
    await this.writeSettings(GAME_SETTINGS_PATH, JSON.stringify(updated, null, 2) + '\n');
    after.gameSettings = updated;
  }

  private writeAssetTags(tags: AssetTags): Promise<void> {
    return this.writeSettings(ASSET_TAGS_PATH, assetTagsToJson(tags));
  }

  private writeTextureSettings(settings: TextureSettingsByPath): Promise<void> {
    return this.writeSettings(TEXTURE_SETTINGS_PATH, textureSettingsToJson(settings));
  }

  private writeFontSettings(settings: FontSettingsByPath): Promise<void> {
    return this.writeSettings(FONT_SETTINGS_PATH, fontSettingsToJson(settings));
  }

  private writeAnimEvents(events: AnimEventsByPath): Promise<void> {
    return this.writeSettings(ANIM_EVENTS_PATH, animEventsToJson(events));
  }

  private async writeSettings(path: string, contents: string): Promise<void> {
    const file = join(this.project.path, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, contents, 'utf8');
  }

  /** Assets that were deleted take their tags, settings and events with them. */
  private async forgetDeleted(contents: ProjectContents): Promise<ProjectContents> {
    const { assetTags = {}, textureSettings = {}, animEvents = {} } = contents;
    const { fontSettings = {} } = contents;
    const existing = new Set(assetFiles(contents));
    const exists = (path: string): boolean => existing.has(path) || isInPackages(path);
    const tags = pruneAssetTags(assetTags, exists);
    const settings = pruneTextureSettings(textureSettings, exists);
    const fonts = pruneFontSettings(fontSettings, exists);
    const events = pruneAnimEvents(animEvents, exists);
    const count = (record: object): number => Object.keys(record).length;
    try {
      if (count(tags) !== count(assetTags)) await this.writeAssetTags(tags);
      if (count(settings) !== count(textureSettings)) await this.writeTextureSettings(settings);
      if (!isDeepStrictEqual(fonts, fontSettings)) await this.writeFontSettings(fonts);
      if (count(events) !== count(animEvents)) await this.writeAnimEvents(events);
    } catch {
      return contents; // those of files that are gone are harmless
    }
    const next: ProjectContents = {
      ...contents,
      assetTags: tags,
      textureSettings: settings,
      fontSettings: fonts,
      animEvents: events,
    };
    if (count(tags) === 0) delete next.assetTags;
    if (count(settings) === 0) delete next.textureSettings;
    if (count(fonts) === 0) delete next.fontSettings;
    if (count(events) === 0) delete next.animEvents;
    return next;
  }

  /** Brings the files of models up to date that were saved again. Returns what did not work. */
  private async updateModels(): Promise<string[]> {
    try {
      const { updated, problems, isUnfinished } = await this.models.update();
      this.updates.push(...updated);
      this.isModelUnfinished = isUnfinished;
      return problems;
    } catch (error) {
      return [`Could not look for changed models: ${(error as Error).message}`];
    }
  }

  private async scan(): Promise<ProjectContents> {
    // With every scan, since packages, their files and `npm install` can all change them.
    ensurePackageTypings(this.project.path);
    try {
      const problems = await this.updateModels();
      const contents = await this.scanner.scan();
      contents.problems = [...contents.problems, ...problems];
      if (this.updates.length > 0) contents.updatedModels = [...this.updates];
      const { packages, scriptSources } = this.scanner;
      ensureScriptTypings(
        this.project.path,
        scriptSources,
        packages.packages.map(({ name }) => name),
        (path) => packages.locate(path),
      );
      return contents;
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
