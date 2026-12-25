import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import {
  withNeeded,
  type LocalPackage,
  type PackageAction,
  type PackageChange,
  type PackageChangeResult,
  type PackageInfo,
} from '../shared/packages';
import {
  addOnlinePackage,
  checkNameIsFree,
  checkOnlinePackage,
  isDownload,
  onlinePackage,
  suggestName,
  unregisterPackage,
} from './projects/online-packages';
import {
  allowOwnCode,
  editorPermission,
  forgetEditorAnswer,
  isTurnedOff,
  packageSource,
  setEditorAllowed,
  turnOff,
  turnOn,
} from './projects/editor-trust';
import { addEditorCode, editorWishes } from './projects/package-editor';
import { readPackageInfo, readPackageJson } from './projects/package-info';
import { readPackageNeeds } from './projects/package-needs';
import { describeNeeds } from './projects/package-problems';
import {
  questionAboutEditor,
  type EditorRequest,
  type Question,
} from './projects/package-question';
import { findUnusedVersions, removeUnusedVersions } from './projects/package-versions';
import {
  Cancelled,
  editCopy,
  importFolder,
  registerPackage,
  removePackage,
  useOwnFolder,
  useVersion,
  type LinkHost,
} from './projects/packages';
import { checkPackageName, packageList } from './projects/template/easel-packages.mjs';

/** The changes for which the user chooses a folder. */
export type FolderAction = Extract<
  PackageAction,
  'create' | 'register' | 'locate' | 'use-folder' | 'edit-copy'
>;

/** What changing packages needs of the editor that asks for it. */
export interface PackageHost extends LinkHost {
  /** The folder of the open project. */
  root: string;
  /** The folders of all projects that Easel knows. */
  projects: () => string[];
  /** Asks the user for the folder of a package. Null means cancelled. */
  chooseFolder: (action: FolderAction, name: string) => Promise<string | null>;
  /** Asks the user whether packages may run code in the editor. */
  askAboutEditor: (question: Question) => Promise<boolean>;
}

/** Does something in the Package Manager. Null means that the user cancelled it. */
export async function changePackage(
  change: PackageChange,
  host: PackageHost,
): Promise<PackageChangeResult | null> {
  try {
    return await apply(change, host);
  } catch (error) {
    if (error instanceof Cancelled) return null;
    throw error;
  }
}

async function apply(
  change: PackageChange,
  host: PackageHost,
): Promise<PackageChangeResult | null> {
  const { root, chooseFolder, trash } = host;
  switch (change.action) {
    case 'add': {
      const { name, version } = change;
      if (version === undefined && isOwnFolder(root, name)) {
        return { name, warning: await importFolder(root, name, host) };
      }
      return { name, warning: await useVersion(root, name, version ?? null, host) };
    }
    case 'use': {
      const { name, version } = change;
      return { name, warning: await useVersion(root, name, version, host) };
    }
    case 'remove':
      await removePackage(root, change.name, host);
      return { name: change.name };
    case 'use-folder':
    case 'edit-copy': {
      const { action, name } = change;
      const folder = await chooseFolder(action, name);
      if (!folder) return null;
      const useFolder = action === 'edit-copy' ? editCopy : useOwnFolder;
      return { name, warning: await useFolder(root, name, folder, host) };
    }
    case 'create':
    case 'register':
    case 'locate': {
      const { action } = change;
      // Before the user looks for a folder in vain.
      if (action === 'locate') checkPackageName(change.name);
      else if (action === 'create' || change.name) checkNameIsFree(change.name);
      const folder = await chooseFolder(action, change.name);
      if (!folder) return null;
      const info = infoOf(folder);
      const name = change.name || (readPackageNeeds(info).name ?? suggestName(info, folder));
      registerPackage(root, name, folder, action);
      return { name };
    }
    case 'ask-editor': {
      const { name } = change;
      const { item, folder } = findPackage(root, name);
      if (!editorWishes(folder)) {
        if (!isTurnedOff(item, folder)) throw new Error(`"${name}" does not extend the editor.`);
        turnOn(item, folder); // there is nothing to ask about
        return { name };
      }
      await askAboutPackage(name, host);
      return { name };
    }
    case 'block-editor': {
      const { item, folder } = findPackage(root, change.name);
      turnOff(item, folder);
      return { name: change.name };
    }
    case 'add-editor': {
      const { name } = change;
      const { item, folder } = findPackage(root, name);
      if (isDownload(folder)) {
        throw new Error('A downloaded version is not changed. Choose Edit a Copy… first.');
      }
      // What is written here is Easel's own, so there is nothing to ask about.
      if (addEditorCode(folder)) allowOwnCode(item, folder);
      return { name };
    }
    case 'unregister':
      await unregisterPackage(root, change.name, trash);
      forgetEditorAnswer(change.name);
      return { name: change.name };
    case 'add-url':
      return { name: await addOnlinePackage(change.url, change.name) };
    case 'check': {
      const checks = change.names.map((name) => checkOnlinePackage(root, name));
      // One that fails does not keep the others from being looked up.
      for (const result of await Promise.allSettled(checks)) {
        if (result.status === 'rejected') throw result.reason;
      }
      return { name: change.names[0] ?? '' };
    }
    case 'clean':
      return cleanVersions(host);
  }
}

/** Asks about what a package and those that come with it bring to the editor, in one question. */
async function askAboutPackage(name: string, { root, askAboutEditor }: PackageHost): Promise<void> {
  const packages = packageList(root, true);
  describeNeeds(root, packages);
  const asked = withNeeded(packages, name).flatMap((item) => {
    if (!item.available || !item.folder) return [];
    const folder = realpathSync(item.folder);
    const isOther = item.name !== name;
    const wishes = wishesOf(folder);
    if (!wishes || (isOther && isTurnedOff(item, folder))) return [];
    const { uses, hasCode } = wishes;
    const { allowed, can = [], asks } = editorPermission(item, folder, uses, hasCode);
    if (allowed && (isOther ? !asks : can.length === uses.length)) return [];
    return [{ item, folder, uses, hasCode, isMore: allowed === true, can }];
  });
  if (asked.length === 0) return;
  const requests = asked.map(({ item, folder, uses, hasCode, isMore, can }): EditorRequest => ({
    title: describe(folder)?.title ?? item.name,
    source: packageSource(item, folder),
    uses: uses.filter((use) => !can.includes(use)),
    hasCode,
    isMore,
  }));
  const isAllowed = await askAboutEditor(questionAboutEditor(requests));
  for (const { item, folder, uses, hasCode } of asked) {
    setEditorAllowed(item, folder, isAllowed, uses, hasCode);
  }
}

/** Null also for a package that is damaged, which is told where its problems are. */
function wishesOf(folder: string): ReturnType<typeof editorWishes> {
  try {
    return editorWishes(folder);
  } catch {
    return null;
  }
}

/** Removes the versions of packages that no project uses anymore, after asking. */
async function cleanVersions({ projects, ask, trash }: PackageHost): Promise<PackageChangeResult> {
  const unused = findUnusedVersions(projects());
  const { folders, unread } = unused;
  if (folders.length === 0) return { name: '', count: 0 };
  const names = folders.map((folder) => {
    const repository = basename(dirname(folder)).replace(/-[0-9a-f]+$/, '');
    const { title = repository, version = '' } = describe(folder) ?? {};
    return `• ${title} ${version} (${basename(folder).slice(0, 7)})`;
  });
  const isMissing =
    unread.length > 0
      ? `\n\nThese projects could not be read. They download their versions again if one of these is theirs:\n${unread.join('\n')}`
      : '';
  const count = folders.length === 1 ? '1 version' : `${folders.length} versions`;
  const answer = await ask({
    message: `Remove ${count} that no project uses?`,
    detail: `${names.join('\n')}\n\nThey go to the trash of your computer, and can be downloaded again. Projects that are not on the list of Easel are not known.${isMissing}`,
    buttons: ['Remove', 'Cancel'],
  });
  if (answer !== 0) throw new Cancelled();
  await removeUnusedVersions(unused, trash);
  return { name: '', count: folders.length };
}

/** A package on this computer as the project uses it, with its real path. */
function findPackage(root: string, name: string): { item: LocalPackage; folder: string } {
  checkPackageName(name);
  const item = packageList(root, true).find((other) => other.name === name);
  if (!item?.folder || !existsSync(item.folder)) {
    throw new Error(`"${name}" is not on this computer.`);
  }
  return { item, folder: realpathSync(item.folder) };
}

/** True if a package that is not a version of an online one can be linked as it is. */
function isOwnFolder(root: string, name: string): boolean {
  if (!onlinePackage(root, name)) return true; // what is wrong with it is told on linking
  const item = packageList(root, true).find((other) => other.name === name);
  return !!item?.folder && item.available && !isDownload(realpathSync(item.folder));
}

function describe(folder: string): PackageInfo | undefined {
  try {
    return readPackageInfo(folder);
  } catch {
    return undefined;
  }
}

function infoOf(folder: string): Readonly<Record<string, unknown>> {
  try {
    return readPackageJson(folder);
  } catch {
    return {};
  }
}

/** True if a message from the renderer is a change the Package Manager can ask for. */
export function isPackageChange(value: unknown): value is PackageChange {
  const { action, name, names, url, version } = (value ?? {}) as Record<string, unknown>;
  const isText = (text: unknown): text is string => typeof text === 'string';
  switch (action) {
    case 'create':
    case 'register':
    case 'locate':
    case 'remove':
    case 'use-folder':
    case 'edit-copy':
    case 'ask-editor':
    case 'block-editor':
    case 'add-editor':
    case 'unregister':
      return isText(name);
    case 'add-url':
      return isText(name) && isText(url);
    case 'check':
      return Array.isArray(names) && names.every(isText);
    case 'add':
      return isText(name) && (version === undefined || isText(version));
    case 'use':
      return isText(name) && (version === null || isText(version));
    case 'clean':
      return true;
    default:
      return false;
  }
}
