import { normalizeTags } from './tags';

/** Where the tags of the assets are kept, as a path below `public` so the game can load it. */
export const ASSET_TAGS_FILE = 'asset-tags.json';

const ASSET_TAGS_FORMAT = 'easel-asset-tags';
const ASSET_TAGS_VERSION = 1;

/** The tags of assets, by the path of the asset below `public`. Assets without tags are left out. */
export type AssetTags = Record<string, string[]>;

/**
 * Reads the file of asset tags. What is not valid is left out, since a file that someone edited by
 * hand should not keep the project from opening.
 */
export function parseAssetTags(text: string): AssetTags {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return {};
  }
  const result: AssetTags = {};
  for (const [path, list] of Object.entries(asRecord(asRecord(data)['tags']))) {
    if (!Array.isArray(list)) continue;
    const tags = normalizeTags(list.filter((tag): tag is string => typeof tag === 'string'));
    if (tags.length > 0) result[path] = tags;
  }
  return result;
}

/** The contents of the file of asset tags, with the paths sorted so that changes are small. */
export function assetTagsToJson(tags: Readonly<AssetTags>): string {
  const sorted = Object.fromEntries(
    Object.entries(tags)
      .filter(([, list]) => list.length > 0)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  const data = { format: ASSET_TAGS_FORMAT, version: ASSET_TAGS_VERSION, tags: sorted };
  return `${JSON.stringify(data, null, 2)}\n`;
}

/** Changes the tags of some assets: `change` gets the tags of an asset and returns its new ones. */
export function updateAssetTags(
  tags: Readonly<AssetTags>,
  paths: readonly string[],
  change: (current: readonly string[]) => readonly string[],
): AssetTags {
  const result: AssetTags = { ...tags };
  for (const path of paths) {
    const next = normalizeTags(change(result[path] ?? []));
    if (next.length > 0) result[path] = next;
    else delete result[path];
  }
  return result;
}

/** Gives the tags of assets that were moved their new paths, from old path to new path. */
export function moveAssetTags(
  tags: Readonly<AssetTags>,
  moves: ReadonlyMap<string, string>,
): AssetTags {
  return Object.fromEntries(
    Object.entries(tags).map(([path, list]) => [moves.get(path) ?? path, list]),
  );
}

/** Leaves out the tags of assets that are gone. */
export function pruneAssetTags(
  tags: Readonly<AssetTags>,
  exists: (path: string) => boolean,
): AssetTags {
  return Object.fromEntries(Object.entries(tags).filter(([path]) => exists(path)));
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
