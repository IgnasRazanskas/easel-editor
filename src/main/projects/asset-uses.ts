import { readFile, stat } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { ANIM_EVENTS_FILE } from '../../shared/anim-events';
import { ASSET_TAGS_FILE } from '../../shared/asset-tags';
import {
  ASSET_USER_KINDS,
  type AssetUser,
  type AssetUserKind,
  type OpenScene,
} from '../../shared/asset-uses';
import { parseFontSettings } from '../../shared/font-settings';
import { GAME_SETTINGS_PATH } from '../../shared/game-settings';
import {
  FONT_SETTINGS_PATH,
  PREFAB_FILE_EXTENSION,
  toAssetPath,
  toProjectPath,
} from '../../shared/project';
import { asRecord, isRecord } from '../../shared/records';
import type { ScriptInfo } from '../../shared/scripts';
import { TEXTURE_SETTINGS_FILE } from '../../shared/texture-settings';
import { mapReferences } from './file-changes';
import { listFiles } from './scanner';

/** Easel's own documents, which name assets as JSON texts. */
const DOCUMENTS: readonly [RegExp, AssetUserKind][] = [
  [/\.scene\.json$/, 'scene'],
  [/\.prefab\.json$/, 'prefab'],
  [/\.material\.json$/, 'material'],
  [/\.animgraph\.json$/, 'animation graph'],
  [/\.sprite\.json$/, 'sprite'],
  [/\.postprocessing\.json$/, 'other'],
];

const CODE = /\.(?:[cm]?[jt]s|[jt]sx|vue|rs)$/;
const OTHER_TEXT = /\.(?:html|css|scss|json|gltf|glsl|vert|frag|wgsl)$/;

/** Where the files of the game are. */
const SEARCHED = /^(?:(?:src|public|server)\/|index\.html$)/;

/**
 * Easel's own code, settings of assets such as their tags, which do not use them, and lightmaps,
 * which only hold what a scene was baked from.
 */
const NOT_SEARCHED = new RegExp(
  `^src/easel/|\\.lightmap\\.json$|\\.d\\.[cm]?ts$|^public/(?:${[
    ASSET_TAGS_FILE,
    TEXTURE_SETTINGS_FILE,
    ANIM_EVENTS_FILE,
  ].join('|')})$`,
);

/** Larger code and data files are bundled libraries and the like. */
const MAX_TEXT_BYTES = 1_000_000;

/** What is searched for. */
interface Targets {
  /** The files to delete, as paths like those of assets. */
  assets: ReadonlySet<string>;
  /** The same files, by their paths relative to the project. */
  files: ReadonlyMap<string, string>;
  /** The script files among them, by the types of the components that their scripts make. */
  components: ReadonlyMap<string, string>;
  /** The prefabs among them, by the ids that their instances name. */
  prefabs: ReadonlyMap<string, string>;
}

/**
 * Finds the files of a project that use some of its assets. A file that is deleted with them does not
 * count. Paths that code puts together while the game runs cannot be found.
 * @param assets The files to delete, as paths like those of assets.
 * @param scripts Those of the project, whose names components have.
 * @param open The open scene, which is searched instead of its file.
 * @param unsaved What other files are searched for instead, by their path below `public`.
 */
export async function findAssetUses(
  root: string,
  assets: readonly string[],
  scripts: readonly ScriptInfo[],
  open?: OpenScene,
  unsaved: ReadonlyMap<string, string> = new Map(),
): Promise<AssetUser[]> {
  const targets = await findTargets(root, assets, scripts);
  const users: AssetUser[] = [];
  const add = (path: string | null, kind: AssetUserKind, uses: Set<string>): void => {
    if (uses.size > 0) users.push({ path, kind, uses: [...uses].sort() });
  };
  const { files } = await listFiles(root);
  for (const path of files) {
    if (!SEARCHED.test(path) || NOT_SEARCHED.test(path)) continue;
    if (targets.files.has(path) || path === open?.path) continue;
    const document = DOCUMENTS.find(([pattern]) => pattern.test(path));
    if (!document && !CODE.test(path) && !OTHER_TEXT.test(path)) continue;
    const full = join(root, path);
    try {
      if (!document && (await stat(full)).size > MAX_TEXT_BYTES) continue;
      const text = unsaved.get(toAssetPath(path) ?? '') ?? (await readFile(full, 'utf8'));
      if (document) add(path, document[1], usesOfDocument(text, targets));
      else if (path === GAME_SETTINGS_PATH) {
        add(path, 'game settings', usesOfSettings(text, targets));
      } else if (path === FONT_SETTINGS_PATH) add(path, 'other', usesOfFonts(text, targets));
      else add(path, CODE.test(path) ? 'script' : 'other', usesOfText(path, text, targets));
    } catch {
      // Deleted or locked since it was listed.
    }
  }
  if (open && !(open.path !== null && targets.files.has(open.path))) {
    add(open.path, 'scene', usesOfDocument(open.contents, targets));
  }
  const order = (user: AssetUser): number => ASSET_USER_KINDS.indexOf(user.kind);
  return users.sort((a, b) => order(a) - order(b) || (a.path ?? '').localeCompare(b.path ?? ''));
}

async function findTargets(
  root: string,
  assets: readonly string[],
  scripts: readonly ScriptInfo[],
): Promise<Targets> {
  const files = new Map(assets.map((asset) => [toProjectPath(asset), asset]));
  const components = new Map<string, string>();
  for (const { name, path } of scripts) {
    const asset = files.get(path);
    if (asset !== undefined) components.set(`script:${name}`, asset);
  }
  const prefabs = new Map<string, string>();
  for (const [path, asset] of files) {
    if (!path.endsWith(`.${PREFAB_FILE_EXTENSION}`)) continue;
    const text = await readFile(join(root, path), 'utf8').catch(() => '');
    const id = objectsOf(parse(text)).find((object) => object['parent'] === null)?.['id'];
    if (typeof id === 'string') prefabs.set(id, asset);
  }
  return { assets: new Set(assets), files, components, prefabs };
}

function parse(text: string): Record<string, unknown> {
  try {
    return asRecord(JSON.parse(text));
  } catch {
    return {}; // damaged; opening it tells what is wrong
  }
}

function objectsOf({ objects }: Record<string, unknown>): Record<string, unknown>[] {
  return Array.isArray(objects) ? objects.filter(isRecord) : [];
}

/** Notes each text that names what is to be deleted. */
function follower({ assets }: Targets, uses: Set<string>): (text: string) => string {
  return (text) => {
    if (assets.has(text)) uses.add(text);
    return text;
  };
}

function usesOfDocument(text: string, targets: Targets): Set<string> {
  const uses = new Set<string>();
  const data = parse(text);
  for (const object of objectsOf(data)) {
    const prefab = targets.prefabs.get(String(asRecord(object['prefab'])['id']));
    if (prefab !== undefined) uses.add(prefab);
    const { components } = object;
    for (const component of Array.isArray(components) ? components : []) {
      const script = targets.components.get(String(asRecord(component)['type']));
      if (script !== undefined) uses.add(script);
    }
  }
  try {
    mapReferences(data, follower(targets, uses));
  } catch {
    // Not shaped like a document of its kind.
  }
  return uses;
}

/** The order of scripts names them too, which is no use of them. */
function usesOfSettings(text: string, targets: Targets): Set<string> {
  const uses = new Set<string>();
  const settings = parse(text);
  delete settings['scriptOrder'];
  delete settings['scriptGroups'];
  mapReferences(settings, follower(targets, uses));
  return uses;
}

/** Fonts use those that they fall back to. The settings of a font are no use of it. */
function usesOfFonts(text: string, { assets }: Targets): Set<string> {
  const others = Object.entries(parseFontSettings(text)).filter(([font]) => !assets.has(font));
  const fallbacks = others.flatMap(([, settings]) => settings.fallbacks ?? []);
  return new Set(fallbacks.filter((path) => assets.has(path)));
}

/** Looks for paths in quotes or `url(…)`: from the root of the game, or relative to the file. */
function usesOfText(file: string, text: string, targets: Targets): Set<string> {
  const uses = new Set<string>();
  const folder = posix.dirname(file);
  const relative = new Set(
    Array.from(text.matchAll(/(?<=["'`(])\.\.?\/[^"'`()\n?#]*/g), ([path]) =>
      posix.join(folder, path),
    ),
  );
  if (file.endsWith('.gltf')) {
    const { buffers, images } = parse(text);
    for (const list of [buffers, images]) {
      for (const item of Array.isArray(list) ? list : []) {
        const { uri } = asRecord(item);
        if (typeof uri === 'string') relative.add(posix.join(folder, uri));
      }
    }
  }
  for (const [path, asset] of targets.files) {
    // Code imports other code without its extension, and `index` by the name of its folder.
    const bare = CODE.test(path) ? path.replace(/\.[^./]+$/, '') : path;
    const isImported =
      relative.has(bare) || (bare.endsWith('/index') && relative.has(posix.dirname(path)));
    if (relative.has(path) || isImported) {
      uses.add(asset);
      continue;
    }
    // The game loads what is in `public` from its root, and Vite the sources from the project's.
    const url = path.startsWith('public/') ? asset : path;
    if (!text.includes(url)) continue;
    const escaped = url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?<=["'\`(])(?:\\.?/)?${escaped}(?=["'\`)?#])`).test(text)) uses.add(asset);
  }
  return uses;
}
