import { existsSync, realpathSync } from 'node:fs';
import type { PackageChange, PackageChangeResult, PackageInfo } from '../shared/packages';
import {
  addOnlinePackage,
  checkNameIsFree,
  checkOnlinePackage,
  downloadPackage,
  isDownload,
  suggestName,
  unregisterPackage,
} from './projects/online-packages';
import { forgetEditorAnswer, packageSource, setEditorAllowed } from './projects/editor-trust';
import { addEditorCode, editorEntry } from './projects/package-editor';
import { readPackageInfo, readPackageJson } from './projects/package-info';
import { linkPackage, registerPackage, updateLink } from './projects/packages';
import { checkPackageName, readRegistry } from './projects/template/easel-packages.mjs';

/** What changing packages needs of the editor that asks for it. */
export interface PackageHost {
  /** The folder of the open project. */
  root: string;
  /** Asks the user for the folder of a package. Null means cancelled. */
  chooseFolder: (action: 'create' | 'register' | 'locate', name: string) => Promise<string | null>;
  /** Moves a file or folder to the system's trash. */
  trash: (path: string) => Promise<void>;
  /**
   * Asks the user whether a package may run code in the editor.
   * @param source Where it comes from: the address of a repository, or a folder.
   */
  askAboutEditor: (title: string, source: string) => Promise<boolean>;
}

/** Does something in the Package Manager. Null means that the user cancelled it. */
export async function changePackage(
  change: PackageChange,
  { root, chooseFolder, trash, askAboutEditor }: PackageHost,
): Promise<PackageChangeResult | null> {
  switch (change.action) {
    case 'add':
    case 'remove': {
      const { name } = change;
      return { name, warning: linkPackage(root, name, change.action === 'add') };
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
      const name = change.name || suggestName(infoOf(folder), folder);
      registerPackage(root, name, folder, action);
      return { name };
    }
    case 'ask-editor': {
      const { name } = change;
      const folder = folderOf(name);
      if (editorEntry(folder) === null) throw new Error(`"${name}" does not extend the editor.`);
      const title = describe(folder)?.title ?? name;
      setEditorAllowed(name, folder, await askAboutEditor(title, packageSource(name, folder)));
      return { name };
    }
    case 'block-editor':
      setEditorAllowed(change.name, folderOf(change.name), false);
      return { name: change.name };
    case 'add-editor': {
      const { name } = change;
      const folder = folderOf(name);
      if (isDownload(folder)) {
        throw new Error('The next download would replace it. Add it to a clone of the repository.');
      }
      // What is written here is Easel's own, so there is nothing to ask about.
      if (addEditorCode(folder)) setEditorAllowed(name, folder, true);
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
    case 'download': {
      const { name, version } = change;
      const warning = await downloadPackage(root, name, version, trash);
      updateLink(root, name);
      return { name, warning };
    }
  }
}

/** The real path of a package on this computer. */
function folderOf(name: string): string {
  checkPackageName(name);
  const { packages } = readRegistry();
  const folder = Object.hasOwn(packages, name) ? packages[name] : undefined;
  if (!folder || !existsSync(folder)) throw new Error(`"${name}" is not on this computer.`);
  return realpathSync(folder);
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
    case 'add':
    case 'remove':
    case 'ask-editor':
    case 'block-editor':
    case 'add-editor':
    case 'unregister':
      return isText(name);
    case 'add-url':
      return isText(name) && isText(url);
    case 'check':
      return Array.isArray(names) && names.every(isText);
    case 'download':
      return isText(name) && (version === null || isText(version));
    default:
      return false;
  }
}
