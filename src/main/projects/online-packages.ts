import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import {
  CHANGELOG_FILE,
  MAX_CHANGELOG_BYTES,
  type VersionNotes,
} from '../../shared/package-changelog';
import { MAX_IMAGE_BYTES, readPackageListing } from '../../shared/package-listing';
import type { OnlinePackage, PackageVersion } from '../../shared/packages';
import { asRecord } from '../../shared/records';
import { writeJson } from './json-file';
import {
  EDITOR_FOLDER,
  PACKAGE_INFO_FILE,
  parsePackageJson,
  readPackageChangelog,
  readPackageJson,
} from './package-info';
import { checkFixedName, readPackageNeeds } from './package-needs';
import { isVersionFolder, NOT_A_PACKAGE } from './package-versions';
import { resolveInside } from './paths';
import { downloadsFolder, removeFolder, withRepositories, type Repository } from './repositories';
import { isSameRepository, repositoryUrl } from './repository-url';
import {
  checkPackageName,
  packageList,
  readLinks,
  readRegistry,
  registryFile,
} from './template/easel-packages.mjs';

type Records = Record<string, OnlinePackage>;

/** What was found in a repository the last time. */
type KnownRepository = Pick<OnlinePackage, 'versions' | 'checked'>;

interface OnlineList {
  /** The online packages that the user has on the list of this computer, by their names. */
  packages: Records;
  /** Other repositories, by address: a project can have another package of the same name. */
  repositories: Record<string, KnownRepository>;
}

/**
 * Where online packages come from. It is not in the registry itself, because every game has its own
 * copy of the code that reads that, which only knows folders.
 */
export function onlineFile(): string {
  return join(dirname(registryFile()), 'online-packages.json');
}

/** What an online package says about itself, whether it is downloaded or not. */
export function previewFolder(name: string): string {
  return join(downloadsFolder(), name, 'preview');
}

/**
 * The folder with the description and images of a package. Null if there is none.
 * @param root The folder of the open project, which can use a version of its own.
 */
export function describedFolder(root: string, name: string): string | null {
  try {
    checkPackageName(name);
    const used = packageList(root, true).find((item) => item.name === name)?.folder;
    return [used, previewFolder(name)].find((path) => path && existsSync(path)) ?? null;
  } catch {
    return null; // the Package Manager says what is wrong with the list
  }
}

/**
 * What is new in the versions of a package. That of a repository comes from its newest version, so
 * that it also tells about those that the project does not have yet.
 */
export function packageChangelog(
  root: string,
  name: string,
  online: OnlinePackage | undefined,
): VersionNotes[] {
  const listed = findOnline(name);
  // A project can have another package than the one of that name on the list.
  const isListed = online && listed && isSameRepository(listed.url, online.url);
  const newest = isListed ? readPackageChangelog(previewFolder(name)) : [];
  if (newest.length > 0) return newest;
  const folder = describedFolder(root, name);
  return folder === null ? [] : readPackageChangelog(folder);
}

/** True for the folder of a downloaded version, and not for one that the user chose. */
export function isDownload(folder: string): boolean {
  if (isVersionFolder(folder)) return true;
  const downloads = downloadsFolder();
  return existsSync(downloads) && resolveInside(realpathSync(downloads), folder) !== null;
}

// --- What is known of online packages -----------------------------------------------------------

function readOnlineList(): OnlineList {
  const file = onlineFile();
  let data: { version?: unknown; packages?: unknown; repositories?: unknown } | null;
  try {
    data = JSON.parse(readFileSync(file, 'utf8')) as typeof data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return { packages: {}, repositories: {} };
    throw new Error(`Cannot read ${file}. ${(error as Error).message}`, { cause: error });
  }
  const { packages } = data ?? {};
  if (data?.version !== 1 || typeof packages !== 'object' || packages === null) {
    throw new Error(`Invalid or unsupported package list in ${file}`);
  }
  for (const [name, value] of Object.entries(packages as Record<string, Partial<OnlinePackage>>)) {
    checkPackageName(name);
    if (typeof value?.url !== 'string' || !Array.isArray(value.versions)) {
      throw new Error(`Invalid package "${name}" in ${file}`);
    }
  }
  // Only a memory of what can be looked up again, so what is wrong in there does not matter.
  const others = Object.entries(asRecord(data.repositories)).filter(([, value]) =>
    Array.isArray(asRecord(value)['versions']),
  );
  const list = { packages, repositories: Object.fromEntries(others) } as OnlineList;
  // Lists from before versions were required also have the default branch in them.
  for (const known of [...Object.values(list.packages), ...Object.values(list.repositories)]) {
    known.versions = known.versions.filter(({ branch }) => !branch);
  }
  return list;
}

export function readOnline(): Records {
  return readOnlineList().packages;
}

/** Reads the file again first, because looking up versions takes a while. */
function updateOnline(change: (list: OnlineList) => void): void {
  const list = readOnlineList();
  change(list);
  writeJson(onlineFile(), { version: 1, ...list });
}

export function findOnline(name: string, records = readOnline()): OnlinePackage | undefined {
  return Object.hasOwn(records, name) ? records[name] : undefined;
}

/**
 * What is known of an online package: the one that the project links, or else the one of that name
 * on the list of this computer. Undefined if it is only a folder.
 */
export function onlinePackage(
  root: string,
  name: string,
  list = readOnlineList(),
): OnlinePackage | undefined {
  const listed = findOnline(name, list.packages);
  const { packages } = readLinks(root);
  const link = Object.hasOwn(packages, name) ? packages[name] : undefined;
  if (typeof link?.url !== 'string') return listed;
  let url: string;
  try {
    url = repositoryUrl(link.url);
  } catch {
    return listed;
  }
  if (listed && isSameRepository(listed.url, url)) return { ...listed, url };
  const known = Object.values(list.packages).find((other) => isSameRepository(other.url, url));
  const { versions, checked } = known ?? list.repositories[url] ?? { versions: [], checked: null };
  return { url, versions, checked, downloaded: null };
}

function requireOnline(root: string, name: string): OnlinePackage {
  const found = onlinePackage(root, name);
  if (!found) throw new Error(`"${name}" is not an online package.`);
  return found;
}

/**
 * Remembers the versions in a repository. The package gets on the list of this computer, unless
 * another one has its name.
 */
export function rememberVersions(name: string, { url, versions }: Repository): void {
  const found = { versions, checked: new Date().toISOString() };
  updateOnline(({ packages, repositories }) => {
    if (!Object.hasOwn(packages, name)) packages[name] = { url, ...found, downloaded: null };
    let isListed = false;
    for (const listed of Object.values(packages)) {
      if (!isSameRepository(listed.url, url)) continue;
      Object.assign(listed, found);
      isListed = true;
    }
    if (isListed) delete repositories[url];
    else repositories[url] = found;
  });
}

/** The version to use when none is chosen. Throws if the author has not published one yet. */
export function requireVersion({ url, suggested }: Repository): PackageVersion {
  if (suggested) return suggested;
  throw new Error(
    `The package at ${url} has no versions yet. Its author has to publish one first, with a tag such as v1.0.0. To try a package of your own, use Add from Folder….`,
  );
}

// --- Addresses and names ------------------------------------------------------------------------

/** The name that a package gives itself, or else that of its folder or repository. */
export function suggestName(info: Readonly<Record<string, unknown>>, place: string): string {
  const own = typeof info['name'] === 'string' ? info['name'].replace(/^@[^/]*\//, '') : '';
  for (const text of [own, basename(place).replace(/\.git$/, '')]) {
    const name = text
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^[^a-z]+|-+$/g, '')
      .slice(0, 64);
    try {
      checkPackageName(name);
      return name;
    } catch {
      // It is empty or reserved.
    }
  }
  throw new Error('Enter a name for the package.');
}

/** Throws if a package on this computer has the name already. */
export function checkNameIsFree(name: string): void {
  checkPackageName(name);
  if (Object.hasOwn(readRegistry().packages, name)) {
    throw new Error(`"${name}" is registered already. Choose another name.`);
  }
  const online = findOnline(name);
  if (online) throw new Error(`"${name}" is listed already, from ${online.url}.`);
}

// --- Descriptions -------------------------------------------------------------------------------

interface Preview {
  commit: string;
  extendsEditor: boolean;
  /** The `package.json`. */
  info: Readonly<Record<string, unknown>>;
  thumbnail: PreviewImage | null;
  screenshots: (PreviewImage & { caption?: string })[];
  changelog: Buffer | null;
}

interface PreviewImage {
  /** With the dot. */
  extension: string;
  contents: Buffer;
}

/** Reads what a version says about itself. Rejects if the repository is not a package. */
async function previewOf(repository: Repository, { commit }: PackageVersion): Promise<Preview> {
  const names = await repository.names(commit);
  const parts = /^(?:scripts|assets|components|game|editor|index\.(?:[cm]?[jt]s|[jt]sx))$/;
  if (!names.some((name) => parts.test(name))) throw new Error(NOT_A_PACKAGE);
  let info: Preview['info'] = {};
  if (names.includes(PACKAGE_INFO_FILE)) {
    try {
      const contents = await repository.read(commit, PACKAGE_INFO_FILE);
      info = parsePackageJson(contents.toString('utf8'));
    } catch {
      // The package still works without its description.
    }
  }
  const readImage = async (path: string): Promise<PreviewImage | null> => {
    if (!path.includes('/') && !names.includes(path)) return null;
    try {
      const contents = await repository.read(commit, path, MAX_IMAGE_BYTES);
      return { extension: extname(path), contents };
    } catch {
      return null; // there is no such file, or it is too large
    }
  };
  const listing = readPackageListing(info);
  const extendsEditor = names.includes(EDITOR_FOLDER);
  const changelog = names.includes(CHANGELOG_FILE)
    ? await repository.read(commit, CHANGELOG_FILE, MAX_CHANGELOG_BYTES).catch(() => null)
    : null;
  const about = { commit, extendsEditor, info, changelog };
  const preview: Preview = { ...about, thumbnail: null, screenshots: [] };
  for (const path of listing.thumbnails) preview.thumbnail ??= await readImage(path);
  for (const { image, caption } of listing.screenshots) {
    const shown = await readImage(image);
    if (shown) preview.screenshots.push({ ...shown, caption });
  }
  return preview;
}

/** Keeps the description of a package under names of our own. */
async function savePreview(name: string, preview: Preview): Promise<void> {
  const folder = previewFolder(name);
  await removeFolder(folder);
  mkdirSync(folder, { recursive: true });
  const save = async (label: string, { extension, contents }: PreviewImage): Promise<string> => {
    const image = label + extension.toLowerCase();
    await writeFile(join(folder, image), contents);
    return image;
  };
  const { displayName, description, version, author, license, homepage, keywords } = preview.info;
  const { name: named, easel } = preview.info;
  const text = { displayName, description, version, author, license, homepage, keywords };
  // Without an image, an empty name also keeps the default ones from being looked for.
  const thumbnail = preview.thumbnail ? await save('thumbnail', preview.thumbnail) : '';
  const screenshots = await Promise.all(
    preview.screenshots.map(async (screenshot, i) => ({
      image: await save(`screenshot-${i + 1}`, screenshot),
      caption: screenshot.caption,
    })),
  );
  if (preview.changelog) await writeFile(join(folder, CHANGELOG_FILE), preview.changelog);
  // Written last, so that the commit is only in there if everything else is too.
  const { commit, extendsEditor } = preview;
  const made = { format: PREVIEW_FORMAT, commit, extendsEditor };
  writeJson(join(folder, PACKAGE_INFO_FILE), {
    ...text,
    name: named,
    easel,
    thumbnail,
    screenshots,
    preview: made,
  });
}

/** Goes up when previews keep more than they did, so that those from before are made again. */
const PREVIEW_FORMAT = 3;

/** The commit that the preview of a package was made of, if there is one. */
function previewedCommit(name: string): string | undefined {
  const { format, commit } = aboutPreview(name);
  return format === PREVIEW_FORMAT && typeof commit === 'string' ? commit : undefined;
}

/** True if the version of a package that was looked up has code for the editor. */
export function previewExtendsEditor(name: string): boolean {
  return aboutPreview(name)['extendsEditor'] === true;
}

function aboutPreview(name: string): Record<string, unknown> {
  try {
    return asRecord(readPackageJson(previewFolder(name))['preview']);
  } catch {
    return {};
  }
}

// --- What the Package Manager does --------------------------------------------------------------

/**
 * Lists the package in a repository. It is not downloaded yet.
 * @param name Empty for the name that the package gives itself.
 * @returns The name it is listed under.
 */
export function addOnlinePackage(address: string, name: string): Promise<string> {
  const url = repositoryUrl(address);
  if (name) checkNameIsFree(name);
  return withRepositories(async (open) => {
    const repository = await open(url);
    const preview = await previewOf(repository, requireVersion(repository));
    const needs = readPackageNeeds(preview.info);
    if (name) checkFixedName(needs, name);
    const chosen = name || (needs.name ?? suggestName(preview.info, url));
    checkNameIsFree(chosen);
    await savePreview(chosen, preview);
    rememberVersions(chosen, repository);
    return chosen;
  });
}

/** Looks up the versions of an online package. */
export async function checkOnlinePackage(root: string, name: string): Promise<void> {
  const { url } = requireOnline(root, name);
  const wasListed = findOnline(name) !== undefined;
  await withRepositories(async (open) => {
    const repository = await open(url);
    const { suggested } = repository;
    const isNews = suggested !== undefined && suggested.commit !== previewedCommit(name);
    const preview = isNews ? await previewOf(repository, suggested) : null;
    const listed = findOnline(name);
    if (wasListed && !listed) return; // it was taken off the list in the meantime
    // The description is that of the package on the list, which can be another one.
    const isSame = !listed || isSameRepository(listed.url, url);
    if (preview && isSame) await savePreview(name, preview);
    rememberVersions(name, repository);
  });
}

/**
 * Takes a package off the list of this computer. A folder that the user chose stays as it is, and
 * so do the versions, which other projects can use.
 * @param trash Moves the downloaded files, which may have been edited, to the system's trash.
 */
export async function unregisterPackage(
  root: string,
  name: string,
  trash: (path: string) => Promise<void>,
): Promise<void> {
  checkPackageName(name);
  if (Object.hasOwn(readLinks(root).packages, name)) {
    throw new Error(`Remove "${name}" from this project first.`);
  }
  if (findOnline(name)) {
    const folder = join(downloadsFolder(), name);
    if (existsSync(folder)) await trash(folder);
    updateOnline(({ packages }) => delete packages[name]);
  }
  const registry = readRegistry();
  delete registry.packages[name];
  writeJson(registryFile(), registry);
}
