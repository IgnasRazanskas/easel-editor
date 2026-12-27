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
import { describeComponentChanges } from './component-changes';
import { findFormerUse } from './former-use';
import { checkGameFiles, updateGameFiles, type OutdatedFiles } from './game-files';
import { writeJson } from './json-file';
import {
  checkNameIsFree,
  onlinePackage,
  rememberVersions,
  requireVersion,
} from './online-packages';
import { componentTypesIn } from './package-components';
import { PACKAGE_INFO_FILE, readPackageJson } from './package-info';
import { checkFixedName, readPackageNeeds, type PackageNeeds } from './package-needs';
import { listOf, questionAbout, type Question } from './package-question';
import { dependentsOf, neededNames, resolvePackages, type PackageSource } from './package-resolver';
import {
  labelOf,
  projectStates,
  registeredState,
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
  const state: PackageState = { ...stateOfFolder(name, item.folder), isFolder: true };
  return changePackages(root, host, () => Promise.resolve(state));
}

/**
 * Removes the link to a package from a project, and asks whether to remove what only it needed.
 * Rejects if another package needs it.
 */
export async function removePackage(root: string, name: string, { ask }: LinkHost): Promise<void> {
  checkPackageName(name);
  const states = Object.hasOwn(readLinks(root).packages, name) ? projectStates(root) : [];
  const removed = states.find((state) => state.name === name);
  const dependents = removed ? dependentsOf(name, states) : [];
  if (removed && dependents.length > 0) {
    const names = dependents.map(({ title }) => title);
    const [verb, them] = names.length === 1 ? ['needs', 'it'] : ['need', 'them'];
    throw new Error(
      `${names.join(' and ')} ${verb} ${removed.title}. Remove ${them} first. Nothing was changed.`,
    );
  }
  const others = states.filter((state) => state !== removed);
  const needed = neededNames(others);
  const unneeded = others.filter((state) => state.auto && !needed.has(state.name));
  let isKept = false;
  if (removed && unneeded.length > 0) {
    const answer = await ask({
      message: `Also remove what came with ${removed.title}?`,
      detail: `${listOf(unneeded.map(labelOf))}\n\nNo other package needs this. Keep it if your game uses it itself.`,
      buttons: ['Remove All', 'Keep', 'Cancel'],
    });
    if (answer >= 2) throw new Cancelled();
    isKept = answer === 1;
  }
  const manifest = readLinks(root);
  delete manifest.packages[name];
  for (const { name: other } of unneeded) {
    if (!isKept) delete manifest.packages[other];
    // Those that a kept one needs are still there because of that.
    else if (dependentsOf(other, unneeded).length === 0) delete manifest.packages[other]?.auto;
  }
  for (const other of [name, ...(isKept ? [] : unneeded.map((state) => state.name))]) {
    setOwnFolder(root, other, null);
  }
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
  const warning = await changePackages(root, host, async (open) => {
    const link = linkIn(readLinks(root).packages, name);
    const version = await findVersion(open, name, online.versions, url, link, wanted);
    const state = await stateOfVersion(open, name, url, version);
    const reason = unusableReason(state);
    if (reason !== null) throw new Error(reason);
    return state;
  });
  setOwnFolder(root, name, null);
  return warning;
}

/**
 * Gives a project a package that the user chose, with all that it needs. Asks the user about what
 * they did not choose themselves. Either all of it is done or nothing.
 * @returns A message for the user about something that is left to do.
 */
async function changePackages(
  root: string,
  host: LinkHost,
  choose: (open: OpenRepository) => Promise<PackageState>,
): Promise<string | undefined> {
  checkPlaceForPackages(root);
  const { changed, outdated, warnings } = await withRepositories(async (open) => {
    const state = await choose(open);
    const current = projectStates(root);
    const existing = current.find(({ name }) => name === state.name);
    const chosen: PackageState = { ...state, auto: existing?.auto ?? false };
    const { packages, warnings } = await resolvePackages(current, chosen, sourceOf(root, open));
    const changed = [...packages.values()].filter((after) => !current.includes(after));
    const outdated = checkFiles(root, changed);
    if (outdated.hasRuntime) await checkFormerUse(root, [...packages.keys()]);
    const components = await componentChanges(root, changed, open);
    const question = questionAbout({
      verb: existing ? 'Use' : 'Import',
      label: labelOf(chosen),
      others: changed
        .filter((after) => after !== chosen)
        .map((after) => describeChange(after, current)),
      components,
      outdated,
    });
    if (question && (await host.ask(question)) !== 0) throw new Cancelled();
    // Also what the project has but this computer does not.
    const needed = neededNames([...packages.values()], [chosen.name]);
    const downloads = [...packages.values()].map(async ({ name, url, pin }) => {
      if (needed.has(name) && url && pin) await downloadVersion(open, url, pin);
    });
    // All of them end before the repositories are cleaned up.
    for (const result of await Promise.allSettled(downloads)) {
      if (result.status === 'rejected') throw result.reason;
    }
    return { changed, outdated, warnings };
  });
  const updated = await updateGameFiles(root, outdated, host.trash);
  warnings.push(...[updated, ensurePackageSupport(root)].filter((text) => text !== undefined));
  // Read again, as downloading takes a while.
  const manifest = readLinks(root);
  for (const state of changed) {
    manifest.packages[state.name] = linkTo(state, linkIn(manifest.packages, state.name));
  }
  writeJson(join(root, packageManifest), manifest);
  return warnings.length > 0 ? warnings.join(' ') : undefined;
}

function sourceOf(root: string, open: OpenRepository): PackageSource {
  return {
    versions: async (url) => (await open(url)).versions,
    has: async (url, commit) => (await open(url)).has(commit),
    describe: (name, url, version) => stateOfVersion(open, name, url, version),
    folder: (name) => registeredState(root, name),
  };
}

/**
 * What other versions change for components in scenes. Versions of packages without components are
 * not downloaded for that.
 */
async function componentChanges(
  root: string,
  changed: readonly PackageState[],
  open: OpenRepository,
): Promise<string[]> {
  const folders = new Map(packageList(root).map(({ name, folder }) => [name, folder]));
  const changes: string[] = [];
  for (const { name, url, pin } of changed) {
    const folder = folders.get(name);
    if (!folder || !url || !pin) continue;
    // One that cannot be read has no components that a scene could use.
    const before = await componentTypesIn(name, folder).catch(() => null);
    if (!before?.types.length) continue;
    const after = await componentTypesIn(name, await downloadVersion(open, url, pin));
    changes.push(...describeComponentChanges(before.types, after.types));
  }
  return changes;
}

function describeChange(after: PackageState, current: readonly PackageState[]): string {
  const before = current.find(({ name }) => name === after.name);
  if (before) {
    return `Changes ${labelOf(before)} to ${after.version.replace(/^v/i, '')}`;
  }
  return `Adds ${labelOf(after)} from ${after.isFolder ? 'your folder on this computer' : after.url}`;
}

/** Undefined for a name that every object has something for, such as `constructor`. */
function linkIn(packages: Record<string, PackageLink>, name: string): PackageLink | undefined {
  return Object.hasOwn(packages, name) ? packages[name] : undefined;
}

/** @param existing What the project says now. It can tell others where a folder comes from. */
function linkTo({ url, pin, auto }: PackageState, existing?: PackageLink): PackageLink {
  const mark = auto ? { auto } : {};
  if (url !== undefined && pin) {
    return { source: 'local', url, version: pin.name, commit: pin.commit, ...mark };
  }
  return existing ?? { source: 'local', ...(url === undefined ? {} : { url }), ...mark };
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
  if (label === undefined) return requireVersion(repository);
  const found = repository.versions.find((version) => version.name === label);
  if (!found) throw new Error(`"${name}" has no version ${label}.`);
  return found;
}

/**
 * Finds out which files of a game its packages need newer. The code that reads the packages has to
 * know of versions, or `npm run dev` would use others than Easel does.
 */
function checkFiles(root: string, changed: readonly PackageState[]): OutdatedFiles {
  const isPlain = changed.every(({ pin, needs }) => pin === undefined && needs.api === undefined);
  if (isPlain) return NOTHING_OUTDATED;
  return checkGameFiles(
    root,
    Math.max(...changed.map(({ needs }) => needs.api ?? 1)),
    changed.map(({ name }) => name),
  );
}

/** Newer files of Easel lack what is a package now, which the game would miss. */
async function checkFormerUse(root: string, linked: string[]): Promise<void> {
  const [part] = await findFormerUse(root, linked);
  if (!part) return;
  throw new Error(
    `This project uses ${part.title}, which was a part of the files of Easel that this replaces and is a package now. First import that package with Add from Git… in the Package Manager, from ${part.url}. Nothing was changed.`,
  );
}

/** For folders of the user that work like before there were versions. */
const NOTHING_OUTDATED: OutdatedFiles = { files: [], changed: [], hasRuntime: false };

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
  if (!onlinePackage(root, name)) {
    throw new Error(`"${name}" has no versions to go back to. Use Locate… to change its folder.`);
  }
  const path = realpathSync(folder);
  checkPackageFolder(realpathSync(root), path);
  const state = { ...stateOfFolder(name, path), isFolder: true };
  // The link stays as it is, for others who open the project.
  const warning = await changePackages(root, host, () => Promise.resolve(state));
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
  const link = linkIn(readLinks(root).packages, name);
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
