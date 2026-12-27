import type { ComponentType } from './component-types';
import type { VersionNotes } from './package-changelog';

/**
 * The version of the API for packages: what is in their `package.json`, what their code for the
 * editor can use, and the files that a game has from Easel. It goes up by one in a release of Easel
 * that adds something for packages, and nothing is ever taken away. Packages that say nothing about
 * it work as they did before there was a number, which counts as 1.
 */
export const EASEL_API = 8;

/** An image in the folder of a package. */
export interface PackageImage {
  /** Its path inside the package, with forward slashes. */
  image: string;
  /** When it was last changed, in milliseconds since 1970. */
  modified: number;
}

export interface PackageScreenshot extends PackageImage {
  caption?: string;
}

/**
 * What a package says about itself, in the `package.json` of its folder. Images are only in here if
 * they exist and can be shown.
 */
export interface PackageInfo {
  /** `displayName` in the file. */
  title?: string;
  description?: string;
  version?: string;
  author?: string;
  license?: string;
  /** An `https` address. */
  homepage?: string;
  keywords?: string[];
  thumbnail?: PackageImage;
  screenshots?: PackageScreenshot[];
}

/**
 * What a package can do besides adding to the window of Easel, if its `package.json` lists it in
 * `easel.uses` and the user allows it. All but {@link USES_WITHOUT_CODE} take code for the editor.
 */
export const PACKAGE_USES = ['programs', 'files', 'build', 'ai'] as const;
export type PackageUse = (typeof PACKAGE_USES)[number];

/**
 * What a package can also do without code for the editor: tell the AI something in files, and bring
 * code that the programs of another package compile or run, such as a game server.
 */
export const USES_WITHOUT_CODE: readonly PackageUse[] = ['programs', 'ai'];

/** In words that go on from "it can" and "it wants to". */
export const USE_TEXTS: Readonly<Record<PackageUse, string>> = {
  programs: 'run programs on this computer',
  files: 'change files of the project outside of public/',
  build: 'add to Build Game',
  ai: 'give the AI Code panel instructions, docs and tools',
};

/** What {@link USES_WITHOUT_CODE} mean for a package without code for the editor. */
const TEXTS_WITHOUT_CODE: Readonly<Partial<Record<PackageUse, string>>> = {
  programs: 'add code to programs that run on this computer, such as a game server',
  ai: 'give the AI Code panel instructions and docs',
};

/** Tells what a package can do or wants to do. */
export function describeUse(use: PackageUse, hasCode: boolean): string {
  return (hasCode ? undefined : TEXTS_WITHOUT_CODE[use]) ?? USE_TEXTS[use];
}

/** What a package brings to the editor that the user has to allow, such as its code in `editor/`. */
export interface PackageEditorCode {
  /** Changes when its files do. Empty without code. */
  version: string;
  /** True for a package without code for the editor, which has something of {@link USES_WITHOUT_CODE}. */
  noCode?: true;
  /** Whether the user lets it run on this computer. Null if they were not asked yet. */
  allowed: boolean | null;
  /** What it wants to do besides that. Left out if there is nothing. */
  uses?: PackageUse[];
  /** The part of it that the user allowed. Left out if there is none. */
  can?: PackageUse[];
  /** True if it wants more than what the user was asked about. It runs without that until then. */
  asks?: true;
}

/** Another package that a package needs. */
export interface PackageNeed {
  name: string;
  /** The oldest version that works, see {@link describeNeed}. */
  version: string;
  /** True if the package also works without it. */
  optional?: true;
}

/** A package that projects can link by its name. */
/** A script that a package offers to start from, in the menu with **New Script**. */
export interface PackageScriptTemplate {
  /** What kind of script it is, such as `Network Script`. */
  title: string;
  /** Its path in the package. */
  file: string;
}

/** Which template of which package a new script is made from. */
export interface NewScriptTemplate {
  package: string;
  file: string;
}

export interface LocalPackage {
  name: string;
  folder: string | null;
  linked: boolean;
  available: boolean;
  /** True for a folder that the user works on in the open project only. */
  own?: true;
  /**
   * The repository of the version that the open project uses. Its files are never changed, because
   * other projects can use the same version. Left out for folders of the user, and for the copies
   * that all projects of this computer shared before each had a version of its own.
   */
  url?: string;
  /** Left out if the package does not describe itself. */
  info?: PackageInfo;
  /** Left out if the package does not extend the editor, or is not on this computer. */
  editor?: PackageEditorCode;
  /** The types of components that it adds. Left out if there are none. */
  components?: ComponentType[];
  /** The scripts that it offers to start from. Left out if there are none. */
  scriptTemplates?: PackageScriptTemplate[];
  /** True if the user turned off what it adds to the editor. It still works in games. */
  off?: true;
  /** The version of the API that the package needs. Left out if it says none. */
  api?: number;
  /** The other packages that it needs. */
  needs?: PackageNeed[];
  /** The names of the packages of the open project that do not work without it. */
  neededBy?: string[];
  /** True if the open project only has it because another package needs it. */
  auto?: true;
  /** What keeps the package from working in the open project, or is wrong with it. */
  problems?: string[];
  /** True if importing the package again offers to solve some of that. */
  canFix?: true;
}

/** A version of an online package: a tag of its repository. */
export interface PackageVersion {
  /** The name of the tag or branch. */
  name: string;
  commit: string;
  /** When it was made, as an ISO date. */
  date: string;
  /**
   * True for a commit of a branch, which is not a version. Projects from before versions were
   * required can still use one, but none is offered anymore.
   */
  branch?: true;
}

/** Where a package comes from, and what is known of its versions. */
export interface OnlinePackage {
  /** The address of its Git repository. */
  url: string;
  /** Newest first. Empty if there are none, or if they were not looked up yet. */
  versions: PackageVersion[];
  /** When the versions were looked up, as an ISO date. */
  checked: string | null;
  /** The version that is used, if it is on this computer. */
  downloaded: PackageVersion | null;
}

/** A package in the Package Manager. It may be neither linked nor on this computer. */
export interface CatalogPackage extends LocalPackage {
  /** Left out for a package that is only a folder on this computer. */
  online?: OnlinePackage;
  /** The name of the version that the open project says it uses, if the package is online. */
  usedVersion?: string;
  /** The names of the versions on this computer, for projects to use. */
  versionsHere?: string[];
  /** When a file in the folder was last changed, in milliseconds since 1970. */
  modified?: number;
  /** True for a package that extends the editor, also if it is not downloaded yet. */
  extendsEditor?: true;
  /** What is new in its versions, newest first. Left out if its author wrote nothing about it. */
  changelog?: VersionNotes[];
}

export type PackageAction = PackageChange['action'];

/** Something to do in the Package Manager. */
export type PackageChange =
  /** The user chooses the folder. Without a name, `register` takes that of the package. */
  | { action: 'create' | 'register' | 'locate'; name: string }
  /**
   * Links a package to the open project. Without a version, a folder of the user is linked as it
   * is, and an online package with its newest version.
   */
  | { action: 'add'; name: string; version?: string }
  /**
   * Changes the version that the open project uses of a package it links, and downloads it if
   * needed. Null is the version that the project says.
   */
  | { action: 'use'; name: string; version: string | null }
  /** Removes the link to a package from the open project. */
  | { action: 'remove'; name: string }
  /** The user chooses a folder that the open project uses instead of a version. */
  | { action: 'use-folder'; name: string }
  /** Clones the version to a folder that the user chooses, which the open project then uses. */
  | { action: 'edit-copy'; name: string }
  /** Turns on what the package adds to the editor, and asks whether it may run code there. */
  | { action: 'ask-editor'; name: string }
  /** Leaves out all that the package adds to the editor, also its components. */
  | { action: 'block-editor'; name: string }
  /** Writes what is needed to extend the editor to a package in a folder of the user. */
  | { action: 'add-editor'; name: string }
  /** Takes a package off the list of this computer. */
  | { action: 'unregister'; name: string }
  /** Lists the package in a Git repository, without a name under that of the package. */
  | { action: 'add-url'; url: string; name: string }
  /** Looks up the versions of online packages. */
  | { action: 'check'; names: string[] }
  /** Removes the versions that no project uses, after asking. */
  | { action: 'clean' };

export interface PackageChangeResult {
  /** The package that was changed, which can have got its name just now. Empty if it was none. */
  name: string;
  /** How many versions were removed. */
  count?: number;
  warning?: string;
}

/**
 * A package and those that come with it because it needs them, also those that they need. The
 * package itself is the first.
 */
export function withNeeded<T extends Pick<LocalPackage, 'name' | 'needs'>>(
  packages: readonly T[],
  name: string,
): T[] {
  const found: T[] = [];
  const names = [name];
  for (const next of names) {
    const item = packages.find((other) => other.name === next);
    if (!item) continue;
    found.push(item);
    for (const { name: needed, optional } of item.needs ?? []) {
      if (!optional && !names.includes(needed)) names.push(needed);
    }
  }
  return found;
}

/** All packages, each after those that it needs, and by name otherwise. */
export function neededFirst<T extends Pick<LocalPackage, 'name' | 'needs'>>(
  packages: readonly T[],
): T[] {
  const sorted = [...packages].sort((a, b) => (a.name < b.name ? -1 : 1));
  const ordered = new Set<T>();
  const open = new Set<T>();
  const add = (item: T): void => {
    if (open.has(item)) return;
    open.add(item);
    for (const need of item.needs ?? []) {
      const other = sorted.find(({ name }) => name === need.name);
      if (other) add(other);
    }
    ordered.add(item);
  };
  sorted.forEach(add);
  return [...ordered];
}

/**
 * Why the editor code of a package cannot do something. Null if it can.
 * @param code Undefined if there is none that can be used.
 */
export function whyNotAllowed(
  title: string,
  code: Omit<PackageEditorCode, 'version'> | undefined,
  use: PackageUse,
): string | null {
  if (!code?.allowed || (code.noCode && !USES_WITHOUT_CODE.includes(use))) {
    return `${title} is not allowed to extend the editor.`;
  }
  if (code.can?.includes(use)) return null;
  return code.uses?.includes(use)
    ? `${title} is not allowed to ${USE_TEXTS[use]}. Allow in Editor… in the Package Manager asks about it.`
    : `${title} has to list "${use}" in "easel.uses" of its package.json before it can ${USE_TEXTS[use]}.`;
}

/** What to call a package: its title, or else the name that code imports it by. */
export function packageTitle({ name, info }: Pick<LocalPackage, 'name' | 'info'>): string {
  return info?.title ?? name;
}

/** Tells why a file of a downloaded version cannot be changed. */
export function downloadedProblem(item: Pick<LocalPackage, 'name' | 'info'>): string {
  return `${packageTitle(item)} is a downloaded version, which other projects can use too. To change it, choose Edit a Copy… in the Package Manager.`;
}

const VERSION =
  /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9a-z-]+(?:\.[0-9a-z-]+)*))?(?:\+[0-9a-z.-]+)?$/i;

/** True for a tag like `v1.2.0`, `1.2` or `2.0.0-beta.1`. Others do not name a version. */
export function isVersionName(name: string): boolean {
  return VERSION.test(name);
}

/** Orders the names of versions like semantic versioning does, oldest first. */
export function compareVersions(a: string, b: string): number {
  const [, ...x] = VERSION.exec(a) ?? [];
  const [, ...y] = VERSION.exec(b) ?? [];
  for (const i of [0, 1, 2]) {
    const difference = Number(x[i] ?? 0) - Number(y[i] ?? 0);
    if (difference !== 0) return difference;
  }
  const [before = '', after = ''] = [x[3], y[3]];
  // 2.0.0-beta comes before 2.0.0.
  if (!before || !after) return Number(!before) - Number(!after);
  return before.localeCompare(after, 'en', { numeric: true });
}

/** Whether a version is the one that is needed, or a newer one that works like it. */
export function fitsVersion(version: string, needed: string): boolean {
  return worksLike(version, needed) && compareVersions(version, needed) >= 0;
}

/** Whether two versions are of one line, so that the newer one can take the place of the other. */
export function worksLike(a: string, b: string): boolean {
  return isVersionName(a) && isVersionName(b) && lineOf(a) === lineOf(b);
}

/** Versions of one line work alike: `1` for 1.4.0, and `0.3` for 0.3.1, as 0.4 can change all. */
function lineOf(version: string): string {
  const [, major, minor] = VERSION.exec(version) ?? [];
  return Number(major) > 0 ? `${Number(major)}` : `0.${Number(minor ?? 0)}`;
}

/** Tells which versions fit, such as `1.2.0 or a newer 1.x`. */
export function describeNeed(needed: string): string {
  return `${needed} or a newer ${lineOf(needed)}.x`;
}

/** True for a version like `2.0.0-beta.1`. */
export function isPreviewVersion(name: string): boolean {
  return Boolean(VERSION.exec(name)?.[4]);
}

/** The version to download when none is chosen: the newest that is not a preview. */
export function suggestedVersion(versions: readonly PackageVersion[]): PackageVersion | undefined {
  return versions.find(({ name }) => !isPreviewVersion(name)) ?? versions[0];
}

/** What to download to be up to date. Null if the package is, or is not downloaded. */
export function packageUpdate({ versions, downloaded }: OnlinePackage): PackageVersion | null {
  const newest = suggestedVersion(versions);
  if (!downloaded || !newest) return null;
  // Changes that are not in a version may not be finished, so any version is better.
  if (downloaded.branch) return newest;
  return compareVersions(newest.name, downloaded.name) > 0 ? newest : null;
}
