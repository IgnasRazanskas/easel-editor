import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parseAssetTags, type AssetTags } from '../../shared/asset-tags';
import { SCENE_FILE_EXTENSION } from '../../shared/ipc';
import {
  ASSET_TAGS_PATH,
  PREFAB_FILE_EXTENSION,
  PUBLIC_FOLDER,
  toAssetPath,
  type FileInfo,
  type ProjectAsset,
  type ProjectContents,
  type ProjectFile,
} from '../../shared/project';
import { collectScripts, indexScriptFile, type ScriptFile } from './script-parser';

const SCENE_SUFFIX = `.${SCENE_FILE_EXTENSION}`;

/** Build output, only skipped at the top level: `src/build` may well hold scripts. */
const OUTPUT_FOLDERS = new Set(['dist', 'build', 'out', 'coverage']);

/** Larger files are bundled libraries, not scripts someone edits. */
const MAX_SCRIPT_BYTES = 1_000_000;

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
  private cache = new Map<string, { stamp: string; file: ScriptFile }>();

  constructor(private readonly root: string) {}

  async scan(): Promise<ProjectContents> {
    const { files, folders } = await listFiles(this.root);
    const cache: typeof this.cache = new Map();
    for (const path of files.filter(isScriptPath)) {
      const entry = await this.readScript(path);
      if (entry) cache.set(path, entry);
    }
    this.cache = cache;
    const { scripts, problems } = collectScripts([...cache.values()].map((entry) => entry.file));
    const prefabs = await this.readFiles(files.filter(isPrefabPath));
    const scriptPaths = new Set(scripts.map((script) => script.path));
    const shown = files.filter(
      (path) => path !== ASSET_TAGS_PATH && (toAssetPath(path) !== null || scriptPaths.has(path)),
    );
    const assetTags = await this.readAssetTags(files);
    return {
      scripts,
      assets: files.flatMap(toAsset),
      folders: folders.flatMap((path) => toAssetPath(path) ?? []),
      prefabs: prefabs.map(({ path, contents }) => ({ path: belowPublic(path), contents })),
      files: await this.describeFiles(shown),
      ...(Object.keys(assetTags).length > 0 ? { assetTags } : {}),
      problems,
    };
  }

  /** Scene files of the project that have prefabs in them, with paths relative to the project. */
  async readScenesWithPrefabs(): Promise<ProjectFile[]> {
    const { files } = await listFiles(this.root);
    const scenes = await this.readFiles(files.filter((path) => path.endsWith(SCENE_SUFFIX)));
    return scenes.filter(({ contents }) => contents.includes('"prefab"'));
  }

  /** All scenes and prefabs of the project, with paths relative to the project. */
  async readScenesAndPrefabs(): Promise<ProjectFile[]> {
    const { files } = await listFiles(this.root);
    return this.readFiles(files.filter((p) => p.endsWith(SCENE_SUFFIX) || isPrefabPath(p)));
  }

  /** The tags of assets, in `public/asset-tags.json`. Nothing if there is no such file. */
  async readAssetTags(files?: readonly string[]): Promise<AssetTags> {
    const listed = files ?? (await listFiles(this.root)).files;
    if (!listed.includes(ASSET_TAGS_PATH)) return {};
    const [file] = await this.readFiles([ASSET_TAGS_PATH]);
    return file ? parseAssetTags(file.contents) : {};
  }

  private async describeFiles(paths: readonly string[]): Promise<FileInfo[]> {
    const describe = async (path: string): Promise<FileInfo[]> => {
      try {
        const { size, mtimeMs } = await stat(join(this.root, path));
        return [{ path, size, modified: Math.round(mtimeMs) }];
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
        files.push({ path, contents: await readFile(join(this.root, path), 'utf8') });
      } catch {
        // Deleted or locked since it was listed.
      }
    }
    return files;
  }

  private async readScript(path: string): Promise<{ stamp: string; file: ScriptFile } | null> {
    const fullPath = join(this.root, path);
    try {
      const { mtimeMs, size } = await stat(fullPath);
      if (size > MAX_SCRIPT_BYTES) return null;
      const stamp = `${mtimeMs}:${size}`;
      const cached = this.cache.get(path);
      if (cached?.stamp === stamp) return cached;
      return { stamp, file: indexScriptFile(path, await readFile(fullPath, 'utf8')) };
    } catch {
      return null; // deleted or locked since it was listed; the next scan will tell
    }
  }
}

/** Files and folders below `root`, as sorted relative paths with forward slashes. */
async function listFiles(root: string): Promise<{ files: string[]; folders: string[] }> {
  const files: string[] = [];
  const folders: string[] = [];
  const visit = async (folder: string): Promise<void> => {
    const entries = await readdir(join(root, folder), { withFileTypes: true });
    for (const entry of entries) {
      const path = folder + entry.name;
      if (entry.isFile()) files.push(path);
      else if (entry.isDirectory() && !isSkipped(path, entry.name)) {
        folders.push(path);
        // A folder we may not read should not hide the rest of the project.
        await visit(`${path}/`).catch(() => undefined);
      }
    }
  };
  await visit('');
  return { files: files.sort(), folders: folders.sort() };
}

function isSkipped(path: string, name: string): boolean {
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

function isPrefabPath(path: string): boolean {
  return isPublic(path) && path.endsWith(`.${PREFAB_FILE_EXTENSION}`);
}

function toAsset(path: string): ProjectAsset[] {
  if (!isPublic(path) || path.endsWith(SCENE_SUFFIX) || path === ASSET_TAGS_PATH) return [];
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  const type = ASSET_TYPES.get(extension);
  return type ? [{ path: belowPublic(path), type }] : [];
}
