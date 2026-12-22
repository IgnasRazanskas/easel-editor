import { readFileSync, realpathSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { PackageInfo } from '../../shared/packages';
import { resolveInside } from './paths';

/** Describes a package, next to its index. The fields are those that npm and Unity use too. */
export const PACKAGE_INFO_FILE = 'package.json';

/** Used when the file does not name an image. */
const DEFAULT_THUMBNAILS = ['thumbnail.png', 'thumbnail.jpg', 'thumbnail.webp'];
const THUMBNAIL_TYPES = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif']);
export const MAX_THUMBNAIL_BYTES = 2_000_000;

/** Longer text is not a description anymore, and would only slow the editor down. */
const MAX_LENGTH = { displayName: 80, description: 2000, version: 40, author: 120 };

type PackageJson = Readonly<Record<string, unknown>>;

/** What the file says. Empty without a file. Throws if it is damaged. */
export function readPackageJson(folder: string): PackageJson {
  let text;
  try {
    text = readFileSync(join(folder, PACKAGE_INFO_FILE), 'utf8');
  } catch {
    return {};
  }
  return parsePackageJson(text);
}

export function parsePackageJson(text: string): PackageJson {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(`Its ${PACKAGE_INFO_FILE} is not valid JSON.`);
  }
  return data !== null && typeof data === 'object' ? (data as PackageJson) : {};
}

/** What a package says about itself. Undefined if that is nothing. */
export function readPackageInfo(folder: string): PackageInfo | undefined {
  const data = readPackageJson(folder);
  const text = (key: keyof typeof MAX_LENGTH, value = data[key]): string | undefined =>
    (typeof value === 'string' && value.trim().slice(0, MAX_LENGTH[key])) || undefined;
  // npm also allows an author with a name, an address and so on.
  const author = data['author'] as { name?: unknown } | null | undefined;
  const info: PackageInfo = {
    title: text('displayName'),
    description: text('description'),
    version: text('version'),
    author: text('author', author?.name ?? author),
    thumbnail: findThumbnail(folder, data)?.modified,
  };
  const known = Object.entries(info).filter(([, value]) => value !== undefined);
  return known.length > 0 ? Object.fromEntries(known) : undefined;
}

/** The absolute path of the image of a package. Null if it has none that can be shown. */
export function packageThumbnail(folder: string): string | null {
  try {
    return findThumbnail(folder, readPackageJson(folder))?.file ?? null;
  } catch {
    return null;
  }
}

/** Where the image of a package can be, relative to its folder. */
export function thumbnailPaths({ thumbnail }: PackageJson): string[] {
  const paths = typeof thumbnail === 'string' ? [thumbnail] : DEFAULT_THUMBNAILS;
  return paths.filter((path) => THUMBNAIL_TYPES.has(extname(path).toLowerCase()));
}

/** Packages can come from anyone, so they only get to show an image in their own folder. */
function findThumbnail(
  folder: string,
  data: PackageJson,
): { file: string; modified: number } | null {
  for (const path of thumbnailPaths(data)) {
    const named = resolveInside(folder, path);
    if (named === null) continue;
    try {
      const file = realpathSync(named);
      if (resolveInside(realpathSync(folder), file) === null) continue; // a link to elsewhere
      const stats = statSync(file);
      if (!stats.isFile() || stats.size > MAX_THUMBNAIL_BYTES) continue;
      return { file, modified: Math.round(stats.mtimeMs) };
    } catch {
      // There is no such file.
    }
  }
  return null;
}
