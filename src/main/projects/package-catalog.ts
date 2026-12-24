import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { CatalogPackage, LocalPackage, PackageInfo } from '../../shared/packages';
import {
  describedFolder,
  findOnline,
  isDownload,
  linkedOnline,
  previewExtendsEditor,
  readOnline,
} from './online-packages';
import { describeEditorCode } from './package-editor';
import { EDITOR_FOLDER, PACKAGE_INFO_FILE, readPackageInfo } from './package-info';
import { packageFiles, packageList, readLinks } from './template/easel-packages.mjs';

/** Every package that is linked to a project, on this computer or listed from a repository. */
export async function packageCatalog(root: string): Promise<CatalogPackage[]> {
  const records = readOnline();
  const items: LocalPackage[] = packageList(root, true);
  const names = new Set(items.map((item) => item.name));
  for (const name of Object.keys(records)) {
    if (!names.has(name)) items.push({ name, folder: null, linked: false, available: false });
  }
  const links = readLinks(root).packages;
  return Promise.all(
    items.map(async (item): Promise<CatalogPackage> => {
      const { name, folder, linked, available } = item;
      const known = findOnline(name, records) ?? linkedOnline(root, name);
      const isDownloaded = available && !!folder && isDownload(realpathSync(folder));
      const usedVersion = linked ? links[name]?.version : undefined;
      const info = describe(name);
      const modified = available && folder ? await newestChange(folder) : undefined;
      const editor =
        available && folder
          ? await describeEditorCode(name, realpathSync(folder)).catch(() => undefined)
          : undefined;
      const extendsEditor = available ? editor !== undefined : previewExtendsEditor(name);
      return {
        ...item,
        ...(info ? { info } : {}),
        ...(editor ? { editor } : {}),
        ...(extendsEditor ? { extendsEditor } : {}),
        // The user can have chosen another folder since it was downloaded.
        ...(known
          ? { online: { ...known, downloaded: isDownloaded ? known.downloaded : null } }
          : {}),
        ...(typeof usedVersion === 'string' ? { usedVersion } : {}),
        ...(modified ? { modified } : {}),
      };
    }),
  );
}

function describe(name: string): PackageInfo | undefined {
  const folder = describedFolder(name);
  try {
    return folder === null ? undefined : readPackageInfo(folder);
  } catch {
    return undefined; // opening the project tells about it, if it is linked
  }
}

/** When a file of a package was last changed. Undefined if that cannot be read. */
async function newestChange(folder: string): Promise<number | undefined> {
  try {
    const { scripts, assets } = await packageFiles(folder);
    const files = [...scripts, ...assets, PACKAGE_INFO_FILE].map((path) => join(folder, path));
    const inside = join(folder, EDITOR_FOLDER);
    if (existsSync(inside)) files.push(...readdirSync(inside).map((name) => join(inside, name)));
    const existing = files.filter((file) => existsSync(file));
    const times = await Promise.all(existing.map(async (file) => (await stat(file)).mtimeMs));
    return times.length > 0 ? times.reduce((a, b) => Math.max(a, b)) : undefined;
  } catch {
    return undefined;
  }
}
