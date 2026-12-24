import { existsSync, realpathSync } from 'node:fs';
import { EASEL_API, isVersionName, type LocalPackage } from '../../shared/packages';
import { readPackageListing } from '../../shared/package-listing';
import { PACKAGE_INFO_FILE, parsePackageJson, readPackageJson } from './package-info';
import { checkFixedName, readPackageNeeds, type PackageNeeds } from './package-needs';
import type { OpenRepository } from './repositories';
import { gameApi, versionFolder } from './template/easel-packages.mjs';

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

/** Fills in what a package of a project needs, and what is wrong with that. */
export function describeNeeds(root: string, item: LocalPackage): void {
  if (!item.linked || !item.available || !item.folder) return;
  const state = stateOfFolder(item.name, realpathSync(item.folder));
  const { api } = state.needs;
  if (api !== undefined) item.api = api;
  const problems: string[] = [];
  const reason = unusableReason(state);
  if (reason !== null) problems.push(reason);
  else if ((api ?? 1) > gameApi(root)) {
    problems.push(`${labelOf(state)} needs newer Easel files in this project.`);
    item.canFix = true;
  }
  if (problems.length > 0) item.problems = problems;
}
