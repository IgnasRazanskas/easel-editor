import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { MAX_IMAGE_BYTES, readPackageListing } from '../../shared/package-listing';
import {
  compareVersions,
  isVersionName,
  suggestedVersion,
  type OnlinePackage,
  type PackageVersion,
} from '../../shared/packages';
import { asRecord } from '../../shared/records';
import { git } from './git';
import { writeJson } from './json-file';
import {
  EDITOR_FOLDER,
  PACKAGE_INFO_FILE,
  parsePackageJson,
  readPackageJson,
} from './package-info';
import { resolveInside } from './paths';
import {
  checkPackageFolder,
  checkPackageName,
  packageFiles,
  readLinks,
  readRegistry,
  registryFile,
} from './template/easel-packages.mjs';

const MAX_VERSIONS = 200;

type Records = Record<string, OnlinePackage>;

/**
 * Where online packages come from. It is not in the registry itself, because every game has its own
 * copy of the code that reads that, which only knows folders.
 */
export function onlineFile(): string {
  return join(dirname(registryFile()), 'online-packages.json');
}

/** Has a folder for each online package, with one for its description and one for its files. */
export function downloadsFolder(): string {
  return join(dirname(registryFile()), 'package-downloads');
}

/** What an online package says about itself, whether it is downloaded or not. */
function previewFolder(name: string): string {
  return join(downloadsFolder(), name, 'preview');
}

/** The folder with the description and image of a package. Null if there is none. */
export function describedFolder(name: string): string | null {
  try {
    checkPackageName(name);
    const { packages } = readRegistry();
    const folder = Object.hasOwn(packages, name) ? packages[name] : undefined;
    return [folder, previewFolder(name)].find((path) => path && existsSync(path)) ?? null;
  } catch {
    return null; // the Package Manager says what is wrong with the list
  }
}

/** True for the folder of a downloaded version, and not for one that the user chose. */
export function isDownload(folder: string): boolean {
  const downloads = downloadsFolder();
  return existsSync(downloads) && resolveInside(realpathSync(downloads), folder) !== null;
}

// --- What is known of online packages -----------------------------------------------------------

export function readOnline(): Records {
  const file = onlineFile();
  let data: { version?: unknown; packages?: unknown } | null;
  try {
    data = JSON.parse(readFileSync(file, 'utf8')) as typeof data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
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
  return packages as Records;
}

/** Reads the file again first, because looking up versions takes a while. */
function updateOnline(change: (records: Records) => void): void {
  const packages = readOnline();
  change(packages);
  writeJson(onlineFile(), { version: 1, packages });
}

export function findOnline(name: string, records = readOnline()): OnlinePackage | undefined {
  return Object.hasOwn(records, name) ? records[name] : undefined;
}

/** What a project says about where to get a package, for computers that do not have it yet. */
export function linkedOnline(root: string, name: string): OnlinePackage | undefined {
  const { packages } = readLinks(root);
  const link = Object.hasOwn(packages, name) ? packages[name] : undefined;
  if (typeof link?.url !== 'string') return undefined;
  try {
    return { url: repositoryUrl(link.url), versions: [], checked: null, downloaded: null };
  } catch {
    return undefined;
  }
}

function requireOnline(root: string, name: string): OnlinePackage {
  const found = findOnline(name) ?? linkedOnline(root, name);
  if (!found) throw new Error(`"${name}" is not an online package.`);
  return found;
}

// --- Addresses and names ------------------------------------------------------------------------

/** Checks the address of a repository. It ends up in the files of projects, which others read. */
export function repositoryUrl(text: string): string {
  const typed = text.trim();
  let url: URL;
  try {
    url = new URL(/^[\w-]+(?:\.[\w-]+)+\//.test(typed) ? `https://${typed}` : typed);
  } catch {
    throw new Error(ADDRESS_HINT);
  }
  if (url.username || url.password) {
    throw new Error('Leave the user name and password out of the address. Git remembers sign-ins.');
  }
  const parts = url.pathname.split('/').filter(Boolean);
  if (url.protocol !== 'https:' || parts.length === 0 || url.search || url.hash) {
    throw new Error(ADDRESS_HINT);
  }
  if (/^(?:www\.)?github\.com$/.test(url.hostname)) {
    if (parts.length !== 2) throw new Error(ADDRESS_HINT);
    return `https://github.com/${parts.join('/').replace(/\.git$/, '')}`;
  }
  return url.origin + '/' + parts.join('/');
}

const ADDRESS_HINT =
  'Enter the https address of a whole Git repository, such as https://github.com/name/repository.';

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

// --- Repositories -------------------------------------------------------------------------------

interface Repository {
  versions: PackageVersion[];
  /** What the version to download says about itself. Null if that was looked up before. */
  preview: Preview | null;
}

interface Preview {
  commit: string;
  extendsEditor: boolean;
  /** The `package.json`. */
  info: Readonly<Record<string, unknown>>;
  thumbnail: PreviewImage | null;
  screenshots: (PreviewImage & { caption?: string })[];
}

interface PreviewImage {
  /** With the dot. */
  extension: string;
  contents: Buffer;
}

/** Makes an empty folder for a while, next to those of the packages. */
async function withFolder<T>(action: (folder: string) => Promise<T>): Promise<T> {
  mkdirSync(downloadsFolder(), { recursive: true });
  const folder = mkdtempSync(join(downloadsFolder(), '.check-'));
  try {
    return await action(folder);
  } finally {
    await remove(folder);
  }
}

async function remove(folder: string): Promise<void> {
  await rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(console.error);
}

/**
 * Looks up the versions of a package and what it says about itself, without its other files.
 * @param previewed The commit that was looked up before, which does not have to be read again.
 */
function inspect(url: string, previewed?: string): Promise<Repository> {
  return withFolder(async (folder) => {
    const cwd = downloadsFolder();
    const run = async (...args: string[]): Promise<string> =>
      (await git(['-C', folder, ...args], cwd)).toString('utf8').trim();
    // Only the commits that have a name. What else is needed is fetched when asked for.
    const partial = ['--depth=1', '--no-single-branch', '--filter=tree:0'];
    await git(['clone', '--bare', '--quiet', ...partial, '--', url, folder], cwd);

    const format =
      '%(refname:strip=2)%09%(objectname)%09%(*objectname)%09%(creatordate:iso-strict)';
    const tags = await run('for-each-ref', `--format=${format}`, 'refs/tags');
    const versions = tags
      .split('\n')
      .map((line): PackageVersion => {
        const [name = '', object = '', commit = '', date = ''] = line.split('\t');
        return { name, commit: commit || object, date };
      })
      .filter(({ name }) => isVersionName(name))
      .sort((a, b) => compareVersions(b.name, a.name))
      .slice(0, MAX_VERSIONS);
    try {
      const name = await run('symbolic-ref', '--short', 'HEAD');
      const latest = await run('log', '-1', '--format=%H%x09%cI', 'HEAD');
      const [commit = '', date = ''] = latest.split('\t');
      versions.push({ name, commit, date, branch: true });
    } catch {
      // It has no default branch.
    }
    const version = suggestedVersion(versions);
    if (!version) throw new Error('The repository is empty.');
    if (version.commit === previewed) return { versions, preview: null };

    const show = (path: string, maxBytes?: number): Promise<Buffer> =>
      git(['-C', folder, 'show', `${version.commit}:${path}`], cwd, maxBytes);
    const names = (await run('ls-tree', '--name-only', '-z', version.commit)).split('\0');
    const parts = /^(?:scripts|assets|editor|index\.(?:[cm]?[jt]s|[jt]sx))$/;
    if (!names.some((name) => parts.test(name))) throw new Error(NOT_A_PACKAGE);
    let info: Preview['info'] = {};
    if (names.includes(PACKAGE_INFO_FILE)) {
      try {
        info = parsePackageJson((await show(PACKAGE_INFO_FILE)).toString('utf8'));
      } catch {
        // The package still works without its description.
      }
    }
    const showImage = async (path: string): Promise<PreviewImage | null> => {
      if (!path.includes('/') && !names.includes(path)) return null;
      try {
        return { extension: extname(path), contents: await show(path, MAX_IMAGE_BYTES) };
      } catch {
        return null; // there is no such file, or it is too large
      }
    };
    const listing = readPackageListing(info);
    const { commit } = version;
    const extendsEditor = names.includes(EDITOR_FOLDER);
    const preview: Preview = { commit, extendsEditor, info, thumbnail: null, screenshots: [] };
    for (const path of listing.thumbnails) preview.thumbnail ??= await showImage(path);
    for (const { image, caption } of listing.screenshots) {
      const shown = await showImage(image);
      if (shown) preview.screenshots.push({ ...shown, caption });
    }
    return { versions, preview };
  });
}

const NOT_A_PACKAGE =
  'This repository is not a package. A package has index.js, scripts/, assets/ or editor/ at the top.';

/** Keeps the description of a package under names of our own. */
async function savePreview(name: string, preview: Preview): Promise<void> {
  const folder = previewFolder(name);
  await remove(folder);
  mkdirSync(folder, { recursive: true });
  const save = async (label: string, { extension, contents }: PreviewImage): Promise<string> => {
    const image = label + extension.toLowerCase();
    await writeFile(join(folder, image), contents);
    return image;
  };
  const { displayName, description, version, author, license, homepage, keywords } = preview.info;
  const text = { displayName, description, version, author, license, homepage, keywords };
  // Without an image, an empty name also keeps the default ones from being looked for.
  const thumbnail = preview.thumbnail ? await save('thumbnail', preview.thumbnail) : '';
  const screenshots = await Promise.all(
    preview.screenshots.map(async (screenshot, i) => ({
      image: await save(`screenshot-${i + 1}`, screenshot),
      caption: screenshot.caption,
    })),
  );
  // Written last, so that the commit is only in there if everything else is too.
  const { commit, extendsEditor } = preview;
  const made = { format: PREVIEW_FORMAT, commit, extendsEditor };
  writeJson(join(folder, PACKAGE_INFO_FILE), { ...text, thumbnail, screenshots, preview: made });
}

/** Goes up when previews keep more than they did, so that those from before are made again. */
const PREVIEW_FORMAT = 1;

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
export async function addOnlinePackage(address: string, name: string): Promise<string> {
  const url = repositoryUrl(address);
  if (name) checkNameIsFree(name);
  const { versions, preview } = await inspect(url);
  const chosen = name || suggestName(preview?.info ?? {}, url);
  checkNameIsFree(chosen);
  if (preview) await savePreview(chosen, preview);
  updateOnline((records) => {
    records[chosen] = { url, versions, checked: new Date().toISOString(), downloaded: null };
  });
  return chosen;
}

/** Looks up the versions of an online package. */
export async function checkOnlinePackage(root: string, name: string): Promise<void> {
  const { url } = requireOnline(root, name);
  const wasListed = findOnline(name) !== undefined;
  const { versions, preview } = await inspect(url, previewedCommit(name));
  if (wasListed && !findOnline(name)) return; // it was taken off the list in the meantime
  if (preview) await savePreview(name, preview);
  updateOnline((records) => {
    const downloaded = findOnline(name, records)?.downloaded ?? null;
    records[name] = { url, versions, checked: new Date().toISOString(), downloaded };
  });
}

/**
 * Downloads a version of a package, for all projects on this computer.
 * @param version Its name, or null for the newest.
 * @param trash Moves the version it replaces, which may have been edited, to the system's trash.
 * @returns A message for the user if the old version could not be moved.
 */
export async function downloadPackage(
  root: string,
  name: string,
  version: string | null,
  trash: (path: string) => Promise<void>,
): Promise<string | undefined> {
  checkPackageName(name);
  const isKnown = (): PackageVersion | undefined => {
    const versions = findOnline(name)?.versions ?? [];
    return version === null ? suggestedVersion(versions) : versions.find((v) => v.name === version);
  };
  if (!isKnown()) await checkOnlinePackage(root, name);
  const found = isKnown();
  if (!found) throw new Error(`"${name}" has no version ${version ?? 'to download'}.`);
  const { url } = requireOnline(root, name);

  const parent = join(downloadsFolder(), name);
  mkdirSync(parent, { recursive: true });
  checkPackageFolder(realpathSync(root), realpathSync(parent));
  const label = found.name.replace(/[^\w.-]+/g, '-');
  const folder = realpathSync(mkdtempSync(join(parent, `${label}-`)));
  let downloaded: PackageVersion;
  try {
    const cwd = downloadsFolder();
    const only = ['--depth=1', '--single-branch', `--branch=${found.name}`];
    await git(['clone', '--quiet', ...only, '--', url, folder], cwd);
    const latest = await git(['-C', folder, 'log', '-1', '--format=%H%x09%cI'], cwd);
    const [commit = '', date = ''] = latest.toString('utf8').trim().split('\t');
    // A branch can have moved on since its versions were looked up.
    downloaded = { ...found, commit, date: commit === found.commit ? found.date : date };
    await rm(join(folder, '.git'), { recursive: true, force: true, maxRetries: 5 });
    const { scripts, assets } = await packageFiles(folder);
    const isPackage = scripts.length + assets.length > 0 || existsSync(join(folder, EDITOR_FOLDER));
    if (!isPackage) throw new Error(NOT_A_PACKAGE);
  } catch (error) {
    await remove(folder);
    throw error;
  }

  const registry = readRegistry();
  const previous = Object.hasOwn(registry.packages, name) ? registry.packages[name] : undefined;
  registry.packages[name] = folder;
  writeJson(registryFile(), registry);
  updateOnline((records) => {
    const record = findOnline(name, records);
    if (!record) return;
    record.downloaded = downloaded;
    const listed = record.versions.findIndex((v) => v.name === downloaded.name);
    if (listed >= 0) record.versions[listed] = downloaded;
  });
  if (!previous || !isDownload(previous) || !existsSync(previous)) return undefined;
  try {
    await trash(previous);
    return undefined;
  } catch {
    return `The previous version could not be moved to the trash. It is still in ${previous}.`;
  }
}

/**
 * Takes a package off the list of this computer. A folder that the user chose stays as it is.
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
    updateOnline((records) => delete records[name]);
  }
  const registry = readRegistry();
  delete registry.packages[name];
  writeJson(registryFile(), registry);
}
