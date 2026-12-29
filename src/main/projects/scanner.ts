import { readFileSync, statSync } from 'node:fs';
import { open, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { isAnimGraphPath } from '../../shared/anim-graph';
import { isSpritePath } from '../../shared/sprites';
import { parseAssetTags, type AssetTags } from '../../shared/asset-tags';
import { BUILD_MARKER } from '../../shared/build';
import { SCENE_FILE_EXTENSION } from '../../shared/ipc';
import { isMaterialPath } from '../../shared/materials';
import { isPostProcessingPath } from '../../shared/post-processing';
import { parseGlb } from '../../shared/models/gltf';
import {
  GLB_HEADER_BYTES,
  glbDescriptionEnd,
  meshInfo,
  type MeshInfo,
} from '../../shared/models/mesh-info';
import { isClipPath, isMeshPath } from '../../shared/models/model-files';
import { GAME_SETTINGS_PATH, gameSettings } from '../../shared/game-settings';
import { parseAnimEvents, type AnimEventsByPath } from '../../shared/anim-events';
import {
  ANIM_EVENTS_PATH,
  ASSET_TAGS_PATH,
  FONT_SETTINGS_PATH,
  isPackageAsset,
  PREFAB_FILE_EXTENSION,
  PUBLIC_FOLDER,
  TEXTURE_SETTINGS_PATH,
  toAssetPath,
  type FileInfo,
  type ProjectAsset,
  type ProjectContents,
  type ProjectFile,
} from '../../shared/project';
import { parseFontSettings, type FontSettingsByPath } from '../../shared/font-settings';
import { parseTextureSettings, type TextureSettingsByPath } from '../../shared/texture-settings';
import {
  collectScripts,
  indexScriptFile,
  type ScriptFile,
  type ScriptSource,
} from './script-parser';
import { PackageIndex } from './package-index';

const SCENE_SUFFIX = `.${SCENE_FILE_EXTENSION}`;

/** Build output, only skipped at exactly these paths: `src/build` may well hold scripts. */
const OUTPUT_FOLDERS = new Set(['dist', 'build', 'out', 'coverage', 'server/target']);

/**
 * Programs such as Cargo put this file in folders that they can fill again, see bford.info/cachedir. A
 * build of a Rust server has thousands of folders, wherever it is.
 */
const CACHE_MARKER = 'CACHEDIR.TAG';

/** Larger files are bundled libraries, not scripts someone edits. */
const MAX_SCRIPT_BYTES = 1_000_000;

/** Files that hold settings of other files, which the Project panel does not list. */
const SETTINGS_PATHS: ReadonlySet<string> = new Set([
  ASSET_TAGS_PATH,
  TEXTURE_SETTINGS_PATH,
  FONT_SETTINGS_PATH,
  ANIM_EVENTS_PATH,
  GAME_SETTINGS_PATH,
]);

/** PlayCanvas asset types by file extension. */
const ASSET_TYPES: ReadonlyMap<string, string> = new Map([
  ['avif', 'texture'],
  ['basis', 'texture'],
  ['dds', 'texture'],
  ['hdr', 'texture'],
  ['jpeg', 'texture'],
  ['jpg', 'texture'],
  ['ktx', 'texture'],
  ['ktx2', 'texture'],
  ['png', 'texture'],
  ['webp', 'texture'],
  ['ttf', 'font'],
  ['glb', 'container'],
  ['gltf', 'container'],
  ['aac', 'audio'],
  ['m4a', 'audio'],
  ['mp3', 'audio'],
  ['ogg', 'audio'],
  ['wav', 'audio'],
  ['css', 'css'],
  ['html', 'html'],
  ['json', 'json'],
  ['txt', 'text'],
  ['frag', 'shader'],
  ['glsl', 'shader'],
  ['vert', 'shader'],
  ['wgsl', 'shader'],
  ['ply', 'gsplat'],
  ['sog', 'gsplat'],
]);

/**
 * Finds the scripts and assets of a project. Scanning again only parses files that changed, so
 * it is cheap enough to do every time the editor gets focus.
 */
export class ProjectScanner {
  packages = new PackageIndex();
  /** Where the scripts are that the last scan found, also those that share a name. */
  scriptSources: readonly ScriptSource[] = [];
  private cache = new Map<string, { stamp: string; file: ScriptFile }>();
  private moduleCache = new Map<string, { stamp: string; file: ScriptFile }>();
  private meshCache = new Map<string, { stamp: string; info: MeshInfo }>();

  constructor(private readonly root: string) {}

  async scan(): Promise<ProjectContents> {
    const { files, folders } = await listFiles(this.root);
    const packages = new PackageIndex();
    await packages.scan(this.root);
    this.packages = packages;
    files.push(...packages.files.keys());
    folders.push(...packages.folders.keys());
    const cache: typeof this.cache = new Map();
    for (const path of files.filter(isScriptPath)) {
      if (isPublic(path) && isPackageAsset(belowPublic(path))) continue;
      const entry = await this.readScript(path);
      if (entry) cache.set(path, entry);
    }
    this.cache = cache;
    const modules: typeof this.moduleCache = new Map();
    const { scripts, sources, problems } = collectScripts(
      [...cache.values()].map((entry) => entry.file),
      (path) => this.readModule(path, modules),
    );
    this.moduleCache = modules;
    this.scriptSources = sources;
    problems.push(...packages.problems);
    const prefabs = await this.readFiles(files.filter(isPrefabPath));
    const scriptPaths = new Set(scripts.map((script) => script.path));
    const shown = files.filter(
      (path) => !SETTINGS_PATHS.has(path) && (toAssetPath(path) !== null || scriptPaths.has(path)),
    );
    const assetTags = await this.readAssetTags(files);
    const textureSettings = await this.readTextureSettings(files);
    const fontSettings = await this.readFontSettings(files);
    const animEvents = await this.readAnimEvents(files);
    const settings = await this.readSettings(GAME_SETTINGS_PATH, files);
    let game;
    if (settings !== null) {
      try {
        game = gameSettings(JSON.parse(settings));
      } catch {
        problems.push(`${GAME_SETTINGS_PATH} is not valid JSON.`);
      }
    }
    const documents = await this.readFiles(files.filter(isDocumentPath));
    const meshes = await this.readMeshes(files);
    return {
      scripts,
      ...(packages.packages.length ? { packages: packages.packages } : {}),
      ...(game ? { gameSettings: game } : {}),
      assets: files.flatMap(toAsset),
      folders: folders.flatMap((path) => toAssetPath(path) ?? []),
      prefabs: prefabs.map(withAssetPath),
      files: await this.describeFiles(shown),
      ...(Object.keys(assetTags).length > 0 ? { assetTags } : {}),
      ...(Object.keys(textureSettings).length > 0 ? { textureSettings } : {}),
      ...(Object.keys(fontSettings).length > 0 ? { fontSettings } : {}),
      ...(Object.keys(animEvents).length > 0 ? { animEvents } : {}),
      ...(documents.length > 0 ? { documents: documents.map(withAssetPath) } : {}),
      ...(meshes.length > 0 ? { meshes } : {}),
      problems,
    };
  }

  /** Scene files of the project that have prefabs in them, with paths relative to the project. */
  async readScenesWithPrefabs(): Promise<ProjectFile[]> {
    const { files } = await listFiles(this.root);
    const scenes = await this.readFiles(files.filter((path) => path.endsWith(SCENE_SUFFIX)));
    return scenes.filter(({ contents }) => contents.includes('"prefab"'));
  }

  /**
   * All files of the project that name other files: scenes, prefabs, materials and animation
   * graphs and, for moved meshes, lightmaps. Paths are relative to the project.
   */
  async readReferringFiles(includeLightmaps = false): Promise<ProjectFile[]> {
    const { files } = await listFiles(this.root);
    const isReferring = (path: string): boolean =>
      path.endsWith(SCENE_SUFFIX) ||
      isPrefabPath(path) ||
      isDocumentPath(path) ||
      (includeLightmaps && path.endsWith('.lightmap.json'));
    return this.readFiles(files.filter(isReferring));
  }

  /** The tags of assets, in `public/asset-tags.json`. Nothing if there is no such file. */
  async readAssetTags(files?: readonly string[]): Promise<AssetTags> {
    const contents = await this.readSettings(ASSET_TAGS_PATH, files);
    return contents === null ? {} : parseAssetTags(contents);
  }

  /** The settings of images, in `public/texture-settings.json`. Nothing if there is none. */
  async readTextureSettings(files?: readonly string[]): Promise<TextureSettingsByPath> {
    const contents = await this.readSettings(TEXTURE_SETTINGS_PATH, files);
    return contents === null ? {} : parseTextureSettings(contents);
  }

  /** The settings of fonts, in `public/font-settings.json`. Nothing if there is none. */
  async readFontSettings(files?: readonly string[]): Promise<FontSettingsByPath> {
    const contents = await this.readSettings(FONT_SETTINGS_PATH, files);
    return contents === null ? {} : parseFontSettings(contents);
  }

  /** The events of clips, in `public/anim-events.json`. Nothing if there is none. */
  async readAnimEvents(files?: readonly string[]): Promise<AnimEventsByPath> {
    const contents = await this.readSettings(ANIM_EVENTS_PATH, files);
    return contents === null ? {} : parseAnimEvents(contents);
  }

  /** @param files Every file of the project, if they were listed already. */
  private async readSettings(path: string, files?: readonly string[]): Promise<string | null> {
    const listed = files ?? (await listFiles(this.root)).files;
    const [file] = listed.includes(path) ? await this.readFiles([path]) : [];
    return file?.contents ?? null;
  }

  private fullPath(path: string): string {
    return this.packages.files.get(path) ?? join(this.root, path);
  }

  private async readMeshes(files: readonly string[]): Promise<MeshInfo[]> {
    const cache: typeof this.meshCache = new Map();
    for (const path of files.filter((file) => isPublic(file) && isMeshPath(file))) {
      const entry = await this.readMesh(path);
      if (entry) cache.set(path, entry);
    }
    this.meshCache = cache;
    return [...cache.values()].map(({ info }) => info);
  }

  /** Describes a mesh. Null if its file is damaged; using it in a scene tells what is wrong. */
  private async readMesh(path: string): Promise<{ stamp: string; info: MeshInfo } | null> {
    const fullPath = this.fullPath(path);
    try {
      const { mtimeMs, size } = await stat(fullPath);
      const stamp = `${fullPath}:${mtimeMs}:${size}`;
      const cached = this.meshCache.get(path);
      if (cached?.stamp === stamp) return cached;
      const file = await open(fullPath);
      try {
        const header = new Uint8Array(GLB_HEADER_BYTES);
        await file.read(header, 0, header.length, 0);
        const description = new Uint8Array(Math.min(glbDescriptionEnd(header), size));
        await file.read(description, 0, description.length, 0);
        const info = { path: belowPublic(path), ...meshInfo(parseGlb(description).json) };
        return { stamp, info };
      } finally {
        await file.close();
      }
    } catch {
      return null;
    }
  }

  private async describeFiles(paths: readonly string[]): Promise<FileInfo[]> {
    const describe = async (path: string): Promise<FileInfo[]> => {
      try {
        const { size, mtimeMs } = await stat(this.fullPath(path));
        return [{ path, size, modified: mtimeMs }];
      } catch {
        return []; // deleted since it was listed
      }
    };
    return (await Promise.all(paths.map(describe))).flat();
  }

  private async readFiles(paths: readonly string[]): Promise<ProjectFile[]> {
    const files: ProjectFile[] = [];
    for (const path of paths) {
      try {
        files.push({ path, contents: await readFile(this.fullPath(path), 'utf8') });
      } catch {
        // Deleted or locked since it was listed.
      }
    }
    return files;
  }

  /**
   * Reads what the code of a package imports from its other files, such as the class that scripts of
   * the game extend. Only what scripts need is read, so this happens while they are linked.
   * @param read Keeps what this scan read.
   */
  private readModule(path: string, read: typeof this.moduleCache): ScriptFile | undefined {
    const known = read.get(path);
    if (known) return known.file;
    const fullPath = this.packages.locateModule(path);
    if (!fullPath) return undefined;
    try {
      const { mtimeMs, size } = statSync(fullPath);
      if (size > MAX_SCRIPT_BYTES) return undefined;
      const stamp = `${fullPath}:${mtimeMs}:${size}`;
      const cached = this.moduleCache.get(path);
      const file =
        cached?.stamp === stamp
          ? cached.file
          : indexScriptFile(path, readFileSync(fullPath, 'utf8'));
      read.set(path, { stamp, file });
      return file;
    } catch {
      return undefined; // deleted or locked meanwhile
    }
  }

  private async readScript(path: string): Promise<{ stamp: string; file: ScriptFile } | null> {
    const fullPath = this.fullPath(path);
    try {
      const { mtimeMs, size } = await stat(fullPath);
      if (size > MAX_SCRIPT_BYTES) return null;
      const stamp = `${fullPath}:${mtimeMs}:${size}`;
      const cached = this.cache.get(path);
      if (cached?.stamp === stamp) return cached;
      return { stamp, file: indexScriptFile(path, await readFile(fullPath, 'utf8')) };
    } catch {
      return null; // deleted or locked since it was listed; the next scan will tell
    }
  }
}

/** What is in the folder of a project, as sorted paths relative to it with forward slashes. */
export interface ProjectFolder {
  files: string[];
  folders: string[];
  /**
   * Folders with files that are not listed: builds of the game, caches of other programs, and what may
   * not be read.
   */
  skipped: string[];
}

export async function listFiles(root: string): Promise<ProjectFolder> {
  const files: string[] = [];
  const folders: string[] = [];
  const skipped: string[] = [];
  const visit = async (folder: string): Promise<void> => {
    const entries = await readdir(join(root, folder), { withFileTypes: true });
    const has = (name: string): boolean => entries.some((entry) => entry.name === name);
    // The game can load everything in public, whatever made it.
    const isCache = !isPublic(folder) && has(CACHE_MARKER);
    // A build of the game can be anywhere in the project, and has no scripts to edit.
    if (folder !== '' && (has(BUILD_MARKER) || isCache)) {
      skipped.push(folder.slice(0, -1));
      return;
    }
    for (const entry of entries) {
      const path = folder + entry.name;
      if (entry.isFile()) files.push(path);
      else if (entry.isDirectory() && !isSkipped(path, entry.name)) {
        folders.push(path);
        // A folder we may not read should not hide the rest of the project.
        await visit(`${path}/`).catch(() => skipped.push(path));
      }
    }
  };
  await visit('');
  return { files: files.sort(), folders: folders.sort(), skipped: skipped.sort() };
}

/** Whether a folder is left out: dependencies, build output and what belongs to other programs. */
export function isSkipped(path: string, name: string): boolean {
  return name === 'node_modules' || name.startsWith('.') || OUTPUT_FOLDERS.has(path);
}

function isScriptPath(path: string): boolean {
  return /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path) && !/\.(?:d\.[cm]?ts|min\.[cm]?js)$/.test(path);
}

function isPublic(path: string): boolean {
  return path.startsWith(PUBLIC_FOLDER);
}

function belowPublic(path: string): string {
  return path.slice(PUBLIC_FOLDER.length);
}

/** Gives a file a path like those of assets. */
function withAssetPath({ path, contents }: ProjectFile): ProjectFile {
  return { path: belowPublic(path), contents };
}

function isPrefabPath(path: string): boolean {
  return isPublic(path) && path.endsWith(`.${PREFAB_FILE_EXTENSION}`);
}

/** True for files edited as documents in the editor. */
function isDocumentPath(path: string): boolean {
  const isDocument = [isMaterialPath, isPostProcessingPath, isAnimGraphPath, isSpritePath];
  return isPublic(path) && isDocument.some((test) => test(path));
}

function toAsset(path: string): ProjectAsset[] {
  if (!isPublic(path) || path.endsWith(SCENE_SUFFIX) || SETTINGS_PATHS.has(path)) return [];
  const type = assetTypeOf(path);
  return type ? [{ path: belowPublic(path), type }] : [];
}

/** The files that only Easel has come first, since they are also JSON and glTF files. */
function assetTypeOf(path: string): string | undefined {
  if (isMaterialPath(path)) return 'material';
  if (isSpritePath(path)) return 'sprite';
  if (isAnimGraphPath(path)) return 'animstategraph';
  if (isMeshPath(path)) return 'render';
  if (isClipPath(path)) return 'animation';
  return ASSET_TYPES.get(path.slice(path.lastIndexOf('.') + 1).toLowerCase());
}
