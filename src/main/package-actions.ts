import type { PackageChange, PackageChangeResult } from '../shared/packages';
import {
  addOnlinePackage,
  checkNameIsFree,
  checkOnlinePackage,
  downloadPackage,
  suggestName,
  unregisterPackage,
} from './projects/online-packages';
import { readPackageJson } from './projects/package-info';
import { linkPackage, registerPackage, updateLink } from './projects/packages';
import { checkPackageName } from './projects/template/easel-packages.mjs';

/** What changing packages needs of the editor that asks for it. */
export interface PackageHost {
  /** The folder of the open project. */
  root: string;
  /** Asks the user for the folder of a package. Null means cancelled. */
  chooseFolder: (action: 'create' | 'register' | 'locate', name: string) => Promise<string | null>;
  /** Moves a file or folder to the system's trash. */
  trash: (path: string) => Promise<void>;
}

/** Does something in the Package Manager. Null means that the user cancelled it. */
export async function changePackage(
  change: PackageChange,
  { root, chooseFolder, trash }: PackageHost,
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
    case 'unregister':
      await unregisterPackage(root, change.name, trash);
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
