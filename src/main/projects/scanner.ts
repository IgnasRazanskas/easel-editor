import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ProjectAsset, ProjectContents } from '../../shared/project';
import { collectScripts, indexScriptFile, type ScriptFile } from './script-parser';

/** Build output, only skipped at the top level: `src/build` may well hold scripts. */
const OUTPUT_FOLDERS = new Set(['dist', 'build', 'out', 'coverage']);

/** Larger files are bundled libraries, not scripts someone edits. */
const MAX_SCRIPT_BYTES = 1_000_000;

const PUBLIC_FOLDER = 'public/';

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
    const paths = await listFiles(this.root);
    const cache: typeof this.cache = new Map();
    for (const path of paths.filter(isScriptPath)) {
      const entry = await this.readScript(path);
      if (entry) cache.set(path, entry);
    }
    this.cache = cache;
    const { scripts, problems } = collectScripts([...cache.values()].map((entry) => entry.file));
    return { scripts, assets: paths.flatMap(toAsset), problems };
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

/** Files below `root`, as sorted relative paths with forward slashes. */
async function listFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  const visit = async (folder: string): Promise<void> => {
    const entries = await readdir(join(root, folder), { withFileTypes: true });
    for (const entry of entries) {
      const path = folder + entry.name;
      if (entry.isFile()) files.push(path);
      else if (entry.isDirectory() && !isSkipped(path, entry.name)) {
        // A folder we may not read should not hide the rest of the project.
        await visit(`${path}/`).catch(() => undefined);
      }
    }
  };
  await visit('');
  return files.sort();
}

function isSkipped(path: string, name: string): boolean {
  return name === 'node_modules' || name.startsWith('.') || OUTPUT_FOLDERS.has(path);
}

function isScriptPath(path: string): boolean {
  return /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path) && !/\.(?:d\.[cm]?ts|min\.[cm]?js)$/.test(path);
}

function toAsset(path: string): ProjectAsset[] {
  if (!path.startsWith(PUBLIC_FOLDER) || path.endsWith('.scene.json')) return [];
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  const type = ASSET_TYPES.get(extension);
  return type ? [{ path: path.slice(PUBLIC_FOLDER.length), type }] : [];
}
