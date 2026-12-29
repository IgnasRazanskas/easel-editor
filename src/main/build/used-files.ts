// Finds out which files of `public` a finished game can load, so that a build has no others.
import { open, readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { ANIM_EVENTS_FILE } from '../../shared/anim-events';
import { isAnimGraphPath } from '../../shared/anim-graph';
import { ASSET_TAGS_FILE, parseAssetTags } from '../../shared/asset-tags';
import { FONT_SETTINGS_FILE, parseFontSettings } from '../../shared/font-settings';
import { GAME_SETTINGS_FILE, gameSettings } from '../../shared/game-settings';
import { SCENE_FILE_EXTENSION } from '../../shared/ipc';
import { isMaterialPath, MATERIAL_MAPS } from '../../shared/materials';
import { parseGlb } from '../../shared/models/gltf';
import { GLB_HEADER_BYTES, glbDescriptionEnd } from '../../shared/models/mesh-info';
import { PREFAB_FILE_EXTENSION } from '../../shared/project';
import { asRecord } from '../../shared/records';
import { mapComponentReferences } from '../../shared/scripts';
import { isSpritePath } from '../../shared/sprites';
import { TEXTURE_SETTINGS_FILE } from '../../shared/texture-settings';
import { textsInCode, textsInData, wordsIn } from './code-texts';
import { FileIndex } from './file-index';

/** Files that hosts, browsers and search engines ask for by themselves, at the top of a site. */
const HOSTING_FILES =
  /^(?:\.well-known\/.+|\.nojekyll|\.htaccess|\.itch\.toml|_headers|_redirects|_routes\.json|cname|web\.config|(?:vercel|netlify|staticwebapp\.config)\.(?:json|toml)|(?:robots|ads|app-ads|humans|llms|security)\.txt|(?:sitemap[^/]*|browserconfig|crossdomain|bingsiteauth)\.xml|favicon\.[^/]+|apple-touch-icon[^/]*\.png|[^/]+\.html?)$/i;

/** Which files a script loads as code cannot be told, so all of it stays. */
const CODE = /\.(?:[cm]?js|wasm)$/i;
const JSON_DATA = /\.(?:json|gltf|webmanifest)$/i;
/** Other files that can name files. */
const TEXT = /\.(?:css|html?|svg|xml|txt|csv|tsv|ya?ml|fnt|atlas|vtt|m3u8?)$/i;

const SETTINGS_FILES = [
  GAME_SETTINGS_FILE,
  ASSET_TAGS_FILE,
  TEXTURE_SETTINGS_FILE,
  FONT_SETTINGS_FILE,
  ANIM_EVENTS_FILE,
];

export interface BuiltGame {
  /** Folder with the build. */
  folder: string;
  /** The files there that came from `public` or a linked package, relative to it. */
  assets: readonly string[];
  /** The scenes in the build. No others are among the assets. */
  scenes: readonly string[];
  /** The other files there that can name assets, such as the page and its styles. */
  others: readonly string[];
  /** Code that is in the build, as it was before it was bundled. */
  code: readonly string[];
  /** Texts of packages that name files. */
  needed: readonly string[];
}

/** The assets that a built game can load, starting with its scenes, settings and code. */
export async function findUsedAssets(game: BuiltGame): Promise<Set<string>> {
  const index = new FileIndex(game.assets);
  const used = new Set<string>();
  const waiting: string[] = [];
  const use = (paths: readonly string[]): void => {
    for (const path of paths) {
      if (used.has(path)) continue;
      used.add(path);
      waiting.push(path);
    }
  };
  const follow = (texts: readonly string[], folder?: string): void => {
    for (const text of texts) use(index.find(text, folder));
  };

  const scenes = new Set(game.scenes);
  use(
    game.assets.filter(
      (path) =>
        scenes.has(path) ||
        SETTINGS_FILES.includes(path) ||
        HOSTING_FILES.test(path) ||
        CODE.test(path),
    ),
  );
  follow(game.needed);
  for (const code of game.code) follow(textsInCode(code));
  for (const path of game.others) follow(await textsInFile(game.folder, path), posix.dirname(path));
  const fonts = game.assets.includes(FONT_SETTINGS_FILE)
    ? parseFontSettings(await readFile(join(game.folder, FONT_SETTINGS_FILE), 'utf8'))
    : {};
  for (let path = waiting.pop(); path !== undefined; path = waiting.pop()) {
    follow(await textsInFile(game.folder, path), posix.dirname(path));
    follow(fonts[path]?.fallbacks ?? []);
  }
  return used;
}

/** The texts of a file that can name other files. */
async function textsInFile(folder: string, path: string): Promise<string[]> {
  const file = join(folder, path);
  if (/\.glb$/i.test(path)) return textsInGlb(file);
  if (/\.[cm]?js$/i.test(path)) return textsInCode(await readFile(file, 'utf8'));
  if (JSON_DATA.test(path)) {
    const text = await readFile(file, 'utf8');
    try {
      return textsInDocument(path, text);
    } catch {
      return wordsIn(text); // damaged, or with comments that the game knows how to read
    }
  }
  return TEXT.test(path) ? wordsIn(await readFile(file, 'utf8')) : [];
}

/** What a JSON file names, for those of Easel only what the loader in `src/easel/` loads. */
function textsInDocument(path: string, text: string): string[] {
  const data: unknown = JSON.parse(text);
  const file = asRecord(data);
  // A font brings the others that it falls back to, once something uses it.
  if ([TEXTURE_SETTINGS_FILE, FONT_SETTINGS_FILE, ANIM_EVENTS_FILE].includes(path)) return [];
  if (path.endsWith('.lightmap.json')) return [];
  // Tags are only there for scripts to find assets by, which no text in them tells.
  if (path === ASSET_TAGS_FILE) return Object.keys(parseAssetTags(text));
  if (path === GAME_SETTINGS_FILE) {
    const { preload, loadingScreen, scriptOrder, importMap } = gameSettings(data);
    return [...preload, loadingScreen.image, ...scriptOrder, ...Object.values(importMap.imports)];
  }
  if (path.endsWith(`.${SCENE_FILE_EXTENSION}`) || path.endsWith(`.${PREFAB_FILE_EXTENSION}`)) {
    return textsInScene(file);
  }
  if (isMaterialPath(path)) return onlyTexts(MATERIAL_MAPS.map((field) => file[field]));
  // Not the `source` of its frames: the images that were packed into an atlas are in its texture.
  if (isSpritePath(path)) return onlyTexts([file['texture']]);
  if (isAnimGraphPath(path)) return clipsInGraph(file);
  return textsInData(data);
}

/** The clips that the states of an animation graph play, in all of its layers. */
export function clipsInGraph(graph: Record<string, unknown>): string[] {
  const layers = [graph, ...listOf(graph['layers']).map(asRecord)];
  const states = layers.flatMap((layer) => listOf(layer['states']).map(asRecord));
  const clips = states.flatMap(({ clip, blend }) =>
    blend ? listOf(asRecord(blend)['clips']).map((part) => asRecord(part)['clip']) : [clip],
  );
  return onlyTexts(clips);
}

/** Objects also say which prefab they come from, but the game does not need it for that. */
function textsInScene(scene: Record<string, unknown>): string[] {
  const { lightmap, skybox } = asRecord(scene['settings']);
  const faces = listOf(skybox).slice(0, 6);
  const components = listOf(scene['objects']).flatMap((object) =>
    listOf(asRecord(object)['components']),
  );
  return [
    ...onlyTexts([lightmap]),
    ...(faces.length === 6 && faces.every(Boolean) ? onlyTexts(faces) : []),
    ...components.flatMap((component) => textsInComponent(asRecord(component))),
  ];
}

/** Fields that the loader leaves alone keep what was chosen before, such as the clip of a graph. */
function textsInComponent({ type, ...props }: Record<string, unknown>): string[] {
  switch (type) {
    case 'element':
      if (props['kind'] === 'group') return [];
      // An image can be a sprite too, of which `spriteFrame` shows one piece.
      return onlyTexts([props['kind'] === 'text' ? props['font'] : props['image']]);
    case 'anim':
      return onlyTexts([props['graph'] ?? props['clip']]);
    case 'light':
      if (props['lightType'] === 'spot') return onlyTexts([props['cookie']]);
      return props['lightType'] === 'point' ? onlyTexts(listOf(props['cookieFaces'])) : [];
  }
  const texts: string[] = [];
  mapComponentReferences(type, props, (text) => {
    texts.push(text);
    return text;
  });
  return texts;
}

/** A model usually has everything in it, but its images can also be files next to it. */
async function textsInGlb(path: string): Promise<string[]> {
  const file = await open(path);
  try {
    const { size } = await file.stat();
    const header = new Uint8Array(GLB_HEADER_BYTES);
    await file.read(header, 0, header.length, 0);
    const description = new Uint8Array(Math.min(glbDescriptionEnd(header), size));
    await file.read(description, 0, description.length, 0);
    const { images = [], buffers = [] } = parseGlb(description).json;
    return onlyTexts([...images, ...buffers].map(({ uri }) => uri));
  } catch {
    return []; // damaged, which the game tells
  } finally {
    await file.close();
  }
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function onlyTexts(values: readonly unknown[]): string[] {
  return values.filter((value): value is string => typeof value === 'string' && value !== '');
}
