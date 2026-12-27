import { readFileSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  CHANGELOG_FILE,
  MAX_CHANGELOG_BYTES,
  readChangelog,
  type VersionNotes,
} from '../../shared/package-changelog';
import { imagePath, MAX_IMAGE_BYTES, readPackageListing } from '../../shared/package-listing';
import type { PackageImage, PackageInfo } from '../../shared/packages';
import { resolveInside } from './paths';

/** Describes a package, next to its index. The fields are those that npm and Unity use too. */
export const PACKAGE_INFO_FILE = 'package.json';

/** Has the code of a package that extends the editor. It is never part of a game. */
export const EDITOR_FOLDER = 'editor';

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
  const listing = readPackageListing(readPackageJson(folder));
  const { title, description, version, author, license, homepage, keywords } = listing;
  const thumbnail = listing.thumbnails.map((path) => findImage(folder, path)).find(Boolean);
  const screenshots = listing.screenshots.flatMap(({ image, caption }) => {
    const found = findImage(folder, image);
    return found ? [{ ...found.image, ...(caption === undefined ? {} : { caption }) }] : [];
  });
  const info: PackageInfo = {
    ...{ title, description, version, author, license, homepage },
    keywords: keywords.length > 0 ? keywords : undefined,
    thumbnail: thumbnail?.image,
    screenshots: screenshots.length > 0 ? screenshots : undefined,
  };
  const known = Object.entries(info).filter(([, value]) => value !== undefined);
  return known.length > 0 ? Object.fromEntries(known) : undefined;
}

/** What a package says is new in its versions. Empty if it says nothing. */
export function readPackageChangelog(folder: string): VersionNotes[] {
  const found = findPackageFile(folder, CHANGELOG_FILE, MAX_CHANGELOG_BYTES);
  try {
    return found ? readChangelog(readFileSync(found.file, 'utf8')) : [];
  } catch {
    return []; // the package works without it
  }
}

/** The absolute path of an image of a package. Null if there is none that can be shown. */
export function packageImage(folder: string, path: string): string | null {
  return findImage(folder, path)?.file ?? null;
}

function findImage(folder: string, path: string): { file: string; image: PackageImage } | null {
  const image = imagePath(path);
  const found = image === null ? null : findPackageFile(folder, image, MAX_IMAGE_BYTES);
  if (image === null || found === null) return null;
  const { file, modified } = found;
  return { file, image: { image, modified: Math.round(modified) } };
}

/**
 * Finds a file of a package. Packages can come from anyone, so they only get to show what is in
 * their own folder. Null if it is elsewhere, also through a link, or missing or too large.
 */
export function findPackageFile(
  folder: string,
  path: string,
  maxBytes: number,
): { file: string; modified: number } | null {
  const named = resolveInside(folder, path);
  if (named === null) return null;
  try {
    const file = realpathSync(named);
    if (resolveInside(realpathSync(folder), file) === null) return null; // a link to elsewhere
    const stats = statSync(file);
    return stats.isFile() && stats.size <= maxBytes ? { file, modified: stats.mtimeMs } : null;
  } catch {
    return null; // there is no such file
  }
}
