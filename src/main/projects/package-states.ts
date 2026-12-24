import { existsSync, realpathSync } from 'node:fs';
import { findOnline, isDownload } from './online-packages';
import { EASEL_API, isVersionName } from '../../shared/packages';
import { readPackageListing } from '../../shared/package-listing';
import { PACKAGE_INFO_FILE, parsePackageJson, readPackageJson } from './package-info';
import { checkFixedName, readPackageNeeds, type PackageNeeds } from './package-needs';
import type { OpenRepository } from './repositories';
import { packageList, readLinks, versionFolder } from './template/easel-packages.mjs';

/** A package as a project uses it, or could. */
export interface PackageState {
  name: string;
  title: string;
  /** What people call the version: its tag, or else the `version` in its `package.json`. */
  version: string;
  needs: PackageNeeds;
  /** The repository it is from, if that is known. */
  url?: string;
  /** The version for the project to say. A folder has none. */
  pin?: { name: string; commit: string };
  /** True for a folder that the user works on. What does not fit there is only told. */
  isFolder?: boolean;
  /** True if the project only has it because another package needs it. */
  auto?: boolean;
}

/** Reads what a package on this computer says. A damaged file says nothing, as for its title. */
export function stateOfFolder(name: string, folder: string): PackageState {
  let info = {};
  try {
    info = readPackageJson(folder);
  } catch {
    // Opening the project tells about it.
  }
  return stateOf(name, info);
}

/** Reads what a version says, without downloading it. */
export async function stateOfVersion(
  open: OpenRepository,
  name: string,
  url: string,
  pin: { name: string; commit: string },
): Promise<PackageState> {
  const folder = versionFolder(url, pin.commit);
  let state = existsSync(folder) ? stateOfFolder(name, folder) : undefined;
  if (!state) {
    const repository = await open(url);
    const contents = await repository
      .read(pin.commit, PACKAGE_INFO_FILE)
      .then((data) => parsePackageJson(data.toString('utf8')))
      .catch(() => ({})); // it works without a description
    state = stateOf(name, contents);
  }
  return { ...state, version: isVersionName(pin.name) ? pin.name : state.version, url, pin };
}

function stateOf(name: string, info: Readonly<Record<string, unknown>>): PackageState {
  const { title = name, version = '' } = readPackageListing(info);
  return { name, title, version, needs: readPackageNeeds(info) };
}

/** The packages of a project as they are now. Nothing is known of those that are missing. */
export function projectStates(root: string): PackageState[] {
  const { packages } = readLinks(root);
  return packageList(root).map(({ name, folder, available, own, url }): PackageState => {
    const { version: label = '', commit, auto, url: from } = packages[name]!;
    const link = { ...(from === undefined ? {} : { url: from }), ...(auto ? { auto } : {}) };
    const pin = url !== undefined && commit ? { name: label, commit } : undefined;
    if (!available || !folder) {
      const nothing: PackageNeeds = { dependencies: [], problems: [] };
      return {
        name,
        title: name,
        version: label,
        needs: nothing,
        ...link,
        ...(pin ? { pin } : {}),
      };
    }
    const state = { ...stateOfFolder(name, folder), ...link };
    const isVersion = isVersionName(label);
    if (pin) return { ...state, pin, version: isVersion ? label : state.version };
    // The copy that older projects share has the version that was downloaded last.
    const isShared = !own && isDownload(realpathSync(folder));
    const shared = isShared ? findOnline(name)?.downloaded?.name : undefined;
    const version = shared !== undefined && isVersionName(shared) ? shared : state.version;
    return { ...state, version, ...(isShared ? {} : { isFolder: true }) };
  });
}

/** The folder of the user for a package of this name, for all projects. */
export function registeredState(root: string, name: string): PackageState | undefined {
  const item = packageList(root, true).find((other) => other.name === name);
  if (!item?.folder || !item.available || item.linked) return undefined;
  if (isDownload(realpathSync(item.folder))) return undefined;
  return { ...stateOfFolder(name, item.folder), isFolder: true };
}

/** What a package is called in messages, such as `Voice Chat 1.2.0`. */
export function labelOf({ title, version }: Pick<PackageState, 'title' | 'version'>): string {
  return [title, version.replace(/^v/i, '')].filter(Boolean).join(' ');
}

/** Why a package cannot be used in any project with this Easel. Null if it can. */
export function unusableReason(state: PackageState): string | null {
  const { name, needs } = state;
  // Newer packages can have what looks wrong to this Easel.
  if ((needs.api ?? 1) > EASEL_API) {
    return `${labelOf(state)} needs a newer Easel. Update Easel to use it.`;
  }
  if (needs.problems.length > 0) {
    return `${labelOf(state)} has mistakes in its package.json. ${needs.problems.join(' ')}`;
  }
  try {
    checkFixedName(needs, name);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}
