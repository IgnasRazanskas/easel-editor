import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { basename, isAbsolute, join, relative } from 'node:path';
import type { PackageVersion } from '../../shared/packages';
import { checkGameFiles, updateGameFiles, type OutdatedFiles } from './game-files';
import { writeJson } from './json-file';
import { checkNameIsFree, onlinePackage, rememberVersions } from './online-packages';
import { PACKAGE_INFO_FILE, readPackageJson } from './package-info';
import { checkFixedName, readPackageNeeds, type PackageNeeds } from './package-needs';
import { questionAbout, type Question } from './package-question';
import {
  labelOf,
  stateOfFolder,
  stateOfVersion,
  unusableReason,
  type PackageState,
} from './package-states';
import { downloadVersion } from './package-versions';
import { cloneRepository, withRepositories, type OpenRepository } from './repositories';
import packageSupport from './template/easel-packages.mjs?raw';
import prefabSupport from 'virtual:easel-prefab-bundle';
import {
  checkPackageFolder,
  checkPackageName,
  packageList,
  ownFoldersFile,
  ownFoldersKey,
  packageManifest,
  readLinks,
  readOwnFolders,
  readRegistry,
  registryFile,
  versionFolder,
  type PackageLink,
} from './template/easel-packages.mjs';

/** What changing the packages of a project needs of the editor. */
export interface LinkHost {
  /** Moves a file or folder to the system's trash. */
  trash: (path: string) => Promise<void>;
  /** Asks the user something. Resolves to the number of the button, of which the last cancels. */
  ask: (question: Question) => Promise<number>;
}

/** The user cancelled a change, so nothing was done. */
export class Cancelled extends Error {
  override name = 'Cancelled';
}

/** Folder arguments come only from the native folder picker. */
export function registerPackage(
  root: string,
  name: string,
  folder: string,
  action: 'create' | 'register' | 'locate',
): void {
  checkPackageName(name);
  if (!isAbsolute(folder)) throw new Error('Choose an absolute package folder.');
  if (action !== 'locate') checkNameIsFree(name);
  const registry = readRegistry();
  checkPackageFolder(root, folder);
  if (action === 'create') mkdirSync(folder, { recursive: true });
  const path = realpathSync(folder);
  checkPackageFolder(realpathSync(root), path);
  const files = readdirSync(path);
  if (action !== 'create') checkFixedName(needsOf(path), name);
  const duplicate = Object.entries(registry.packages).find(
    ([key, value]) => key !== name && relative(value, path) === '',
  );
  if (duplicate) throw new Error(`This folder is registered as "${duplicate[0]}".`);
  if (action === 'create') {
    if (files.length) throw new Error('Choose a new or empty folder for the package.');
    mkdirSync(join(path, 'assets'));
    mkdirSync(join(path, 'scripts'));
    writeFileSync(
      join(path, 'index.js'),
      '// Export the public API of this package here.\nexport {};\n',
      { flag: 'wx' },
    );
    const info = { name, displayName: titleOf(name), description: '', version: '0.1.0' };
    writeFileSync(join(path, PACKAGE_INFO_FILE), JSON.stringify(info, null, 2) + '\n', {
      flag: 'wx',
    });
  }
  registry.packages[name] = path;
  writeJson(registryFile(), registry);
}

/** What a package in a folder needs. A damaged file does not keep it from being used. */
function needsOf(folder: string): PackageNeeds {
  try {
    return readPackageNeeds(readPackageJson(folder));
  } catch {
    return readPackageNeeds({});
  }
}

/** Turns `tween-library` into `Tween Library`. */
function titleOf(name: string): string {
  const words = name.split(/[-_]+/).filter(Boolean);
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

/** Links the folder of a package on this computer to a project, as it is. */
export async function importFolder(
  root: string,
  name: string,
  host: LinkHost,
): Promise<string | undefined> {
  checkPackageName(name);
  const item = packageList(root, true).find((other) => other.name === name);
  if (!item?.folder || !item.available) {
    throw new Error(`Download or locate "${name}" before importing it.`);
  }
  checkPlaceForPackages(root);
  const outdated = await askAboutFiles(root, stateOfFolder(name, item.folder), 'Import', host);
  const warning = await updateFiles(root, outdated, host);
  const manifest = readLinks(root);
  if (!Object.hasOwn(manifest.packages, name)) manifest.packages[name] = { source: 'local' };
  writeJson(join(root, packageManifest), manifest);
  return warning;
}

/** Removes the link to a package from a project. */
export function removePackage(root: string, name: string): void {
  checkPackageName(name);
  const manifest = readLinks(root);
  delete manifest.packages[name];
  setOwnFolder(root, name, null);
  writeJson(join(root, packageManifest), manifest);
}

function checkPlaceForPackages(root: string): void {
  if (existsSync(join(root, 'public/__packages'))) {
    throw new Error('Move public/__packages before using linked packages.');
  }
}

// --- Versions ------------------------------------------------------------------------------------

/**
 * Makes a project use a version of an online package, and links it if it was not. Other projects
 * keep theirs. Downloads it if this computer does not have it.
 * @param wanted The name of the version. Null for the one that the project names, or else the
 * newest.
 * @returns A message for the user about something that is left to do.
 */
export async function useVersion(
  root: string,
  name: string,
  wanted: string | null,
  host: LinkHost,
): Promise<string | undefined> {
  checkPackageName(name);
  const online = onlinePackage(root, name);
  if (!online) throw new Error(`"${name}" is not an online package.`);
  const { url } = online;
  checkPlaceForPackages(root);
  const { pin, outdated } = await withRepositories(async (open) => {
    const { packages } = readLinks(root);
    const link = Object.hasOwn(packages, name) ? packages[name] : undefined;
    const version = await findVersion(open, name, online.versions, url, link, wanted);
    const state = await stateOfVersion(open, name, url, version);
    const reason = unusableReason(state);
    if (reason !== null) throw new Error(reason);
    const outdated = await askAboutFiles(root, state, link ? 'Use' : 'Import', host);
    await downloadVersion(open, url, version);
    return { pin: version, outdated };
  });
  const warning = await updateFiles(root, outdated, host);
  // Read again, as downloading takes a while.
  const manifest = readLinks(root);
  const { name: version, commit } = pin;
  manifest.packages[name] = { source: 'local', url, version, commit };
  writeJson(join(root, packageManifest), manifest);
  setOwnFolder(root, name, null);
  return warning;
}

/** Finds the commit of a version. Only asks the repository if this computer lacks the version. */
async function findVersion(
  open: OpenRepository,
  name: string,
  known: readonly PackageVersion[],
  url: string,
  link: PackageLink | undefined,
  wanted: string | null,
): Promise<Pick<PackageVersion, 'name' | 'commit'>> {
  if (wanted === null && link?.commit) return { name: link.version ?? '', commit: link.commit };
  const label = wanted ?? link?.version;
  const listed = label === undefined ? undefined : known.find((version) => version.name === label);
  if (listed && existsSync(versionFolder(url, listed.commit))) return listed;
  const repository = await open(url);
  rememberVersions(name, repository);
  if (label === undefined) return repository.suggested;
  const found = repository.versions.find((version) => version.name === label);
  if (!found) throw new Error(`"${name}" has no version ${label}.`);
  return found;
}

/**
 * Finds out which files of a game a package needs newer, and asks the user if that is more than
 * the code that reads its packages. That has to know of versions, or `npm run dev` would use others
 * than Easel does.
 */
async function askAboutFiles(
  root: string,
  state: PackageState,
  verb: 'Import' | 'Use',
  { ask }: LinkHost,
): Promise<OutdatedFiles> {
  const { api } = state.needs;
  const isPlain = state.pin === undefined && api === undefined;
  const outdated = isPlain ? NOTHING_OUTDATED : checkGameFiles(root, api);
  const question = questionAbout({ verb, label: labelOf(state), outdated });
  if (question && (await ask(question)) !== 0) throw new Cancelled();
  return outdated;
}

/** For a folder of the user that works like before there were versions. */
const NOTHING_OUTDATED: OutdatedFiles = { files: [], changed: [], hasRuntime: false };

/** @returns A message for the user about something that is left to do. */
async function updateFiles(
  root: string,
  outdated: OutdatedFiles,
  { trash }: LinkHost,
): Promise<string | undefined> {
  const updated = await updateGameFiles(root, outdated, trash);
  return [updated, ensurePackageSupport(root)].filter(Boolean).join(' ') || undefined;
}

// --- Folders of the user for one project ---------------------------------------------------------

/**
 * Makes a project use a folder of the user instead of a version, on this computer. Others who open
 * the project go on using the version.
 */
export async function useOwnFolder(
  root: string,
  name: string,
  folder: string,
  host: LinkHost,
): Promise<string | undefined> {
  checkPackageName(name);
  if (!isAbsolute(folder)) throw new Error('Choose an absolute package folder.');
  if (!Object.hasOwn(readLinks(root).packages, name)) {
    throw new Error(`Import "${name}" into this project first.`);
  }
  const path = realpathSync(folder);
  checkPackageFolder(realpathSync(root), path);
  const outdated = await askAboutFiles(root, stateOfFolder(name, path), 'Use', host);
  const warning = await updateFiles(root, outdated, host);
  setOwnFolder(root, name, path);
  return warning;
}

/** Clones the version that a project uses to a folder where the user can change it, and uses that. */
export async function editCopy(
  root: string,
  name: string,
  folder: string,
  host: LinkHost,
): Promise<string | undefined> {
  checkPackageName(name);
  const link = readLinks(root).packages[name];
  if (!link?.url || !link.commit) throw new Error(`"${name}" does not use a version here.`);
  if (!isAbsolute(folder)) throw new Error('Choose an absolute package folder.');
  checkPackageFolder(root, folder);
  if (existsSync(folder) && readdirSync(folder).length > 0) {
    throw new Error(`${basename(folder)} has files in it. Choose a new or empty folder.`);
  }
  // It was checked that the commit belongs to the repository, or else there is no such folder.
  await withRepositories((open) =>
    downloadVersion(open, link.url!, { name: link.version ?? name, commit: link.commit! }),
  );
  await cloneRepository(link.url, link.commit, folder);
  return useOwnFolder(root, name, folder, host);
}

/** @param folder Null to go back to the version that the project says. */
function setOwnFolder(root: string, name: string, folder: string | null): void {
  const list = readOwnFolders();
  const known = ownFoldersKey(root, list);
  if (folder === null && (known === undefined || !Object.hasOwn(list.projects[known]!, name)))
    return;
  const key = known ?? realpathSync(root);
  const folders = { ...list.projects[key] };
  if (folder === null) delete folders[name];
  else folders[name] = folder;
  if (Object.keys(folders).length > 0) list.projects[key] = folders;
  else delete list.projects[key];
  writeJson(ownFoldersFile(), list);
}

// --- The files of a project ----------------------------------------------------------------------

/** Upgrade the previous Easel template at its extension points. Leave custom configs alone. */
function ensurePackageSupport(root: string): string | undefined {
  const helper = join(root, 'easel-packages.mjs');
  if (!existsSync(helper)) writeFileSync(helper, packageSupport, { flag: 'wx' });
  const prefabs = join(root, '.easel/refresh-prefabs.mjs');
  if (!existsSync(prefabs)) {
    mkdirSync(join(root, '.easel'), { recursive: true });
    writeFileSync(prefabs, prefabSupport, { flag: 'wx' });
  }
  const vite = readdirSync(root).find((name) => /^vite\.config\.[cm]?[jt]s$/.test(name));
  const config = join(root, vite ?? 'vite.config.mjs');
  const plugin = "import { linkedPackages } from './easel-packages.mjs';\n";
  if (!vite) {
    writeFileSync(config, plugin + 'export default { plugins: [linkedPackages()] };\n', {
      flag: 'wx',
    });
    return;
  }
  const source = readFileSync(config, 'utf8');
  if (!source.includes('linkedPackages(')) {
    const marker = 'const plugins = [gameScripts()];';
    if (!source.includes(marker) || !source.includes('virtual:public-scripts')) {
      return (
        'For npm run dev and builds, add linkedPackages() from ./easel-packages.mjs to the plugins in ' +
        vite +
        '. See docs/packages.md for script registration.'
      );
    }
    writeFileSync(
      config,
      plugin + source.replace(marker, 'const plugins = [linkedPackages(), gameScripts()];'),
    );
  }
  const main = join(root, 'src/main.js');
  if (!existsSync(main)) return;
  const code = readFileSync(main, 'utf8');
  if (code.includes('virtual:easel-packages')) return;
  const settings = 'const settings = await readGameSettings();';
  const scripts = 'const scripts = [';
  if (
    !code.includes('virtual:public-scripts') ||
    !code.includes(settings) ||
    !code.includes(scripts)
  ) {
    return 'For automatic package script registration in your custom entry point, see docs/packages.md.';
  }
  writeFileSync(
    main,
    "import { packageImports, packageScripts } from 'virtual:easel-packages';\n" +
      code
        .replace(
          settings,
          settings + '\n  Object.assign(settings.importMap.imports, packageImports);',
        )
        .replace(scripts, scripts + '\n    ...packageScripts,'),
  );
}
