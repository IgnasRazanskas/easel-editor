import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  EASEL_API,
  isVersionName,
  type CatalogPackage,
  type LocalPackage,
  type OnlinePackage,
  type PackageInfo,
  type PackageNeed,
  type PackageVersion,
} from '../../shared/packages';
import {
  describedFolder,
  isDownload,
  onlinePackage,
  packageChangelog,
  previewExtendsEditor,
  readOnline,
} from './online-packages';
import { describeAi } from './package-ai';
import { describeComponents } from './package-components';
import { describeEditorCode } from './package-editor';
import { EDITOR_FOLDER, PACKAGE_INFO_FILE, readPackageInfo } from './package-info';
import { describeNeeds, listNeeds } from './package-problems';
import { stateOfFolder } from './package-states';
import {
  packageFiles,
  packageList,
  readLinks,
  versionFolder,
  type PackageLink,
} from './template/easel-packages.mjs';

/** Every package that is linked to a project, on this computer or listed from a repository. */
export async function packageCatalog(root: string): Promise<CatalogPackage[]> {
  const records = readOnline();
  const items: LocalPackage[] = packageList(root, true);
  const names = new Set(items.map((item) => item.name));
  for (const name of Object.keys(records)) {
    if (!names.has(name)) items.push({ name, folder: null, linked: false, available: false });
  }
  const links = readLinks(root).packages;
  describeNeeds(root, items);
  await describeComponents(items);
  const catalog = await Promise.all(
    items.map(async (item): Promise<CatalogPackage> => {
      const { name, folder, linked, available } = item;
      const isTooNew = (item.api ?? 1) > EASEL_API;
      const known = onlinePackage(root, name);
      const link = linked ? links[name] : undefined;
      const usedVersion = link?.version;
      const info = describe(root, name);
      const modified = available && folder ? await newestChange(folder) : undefined;
      const editor =
        available && folder && !isTooNew
          ? await describeEditorCode(item, realpathSync(folder)).catch(() => undefined)
          : undefined;
      const extendsEditor = available
        ? editor !== undefined && !editor.noCode
        : previewExtendsEditor(name);
      const needs = item.needs ?? (linked ? [] : needsOf(root, name));
      const downloaded = known ? versionInUse(item, link, known) : null;
      // A folder of the user tells about itself, also if there is a repository with other versions.
      const changelog = packageChangelog(root, name, available && !downloaded ? undefined : known);
      return {
        ...item,
        ...(info ? { info } : {}),
        ...(editor ? { editor } : {}),
        ...(extendsEditor ? { extendsEditor } : {}),
        ...(needs.length > 0 ? { needs } : {}),
        ...(known
          ? {
              online: { ...known, downloaded },
              versionsHere: known.versions
                .filter(({ commit }) => existsSync(versionFolder(known.url, commit)))
                .map((version) => version.name),
            }
          : {}),
        ...(typeof usedVersion === 'string' ? { usedVersion } : {}),
        ...(modified ? { modified } : {}),
        ...(changelog.length > 0 ? { changelog } : {}),
      };
    }),
  );
  describeAi(catalog);
  return catalog;
}

/** The version in the folder of a package. Null if it is a folder that the user chose. */
function versionInUse(
  { folder, available, url }: LocalPackage,
  link: PackageLink | undefined,
  { versions, downloaded }: OnlinePackage,
): PackageVersion | null {
  if (!available || !folder) return null;
  // The one copy of this computer, from before each project had a version of its own.
  if (url === undefined) return isDownload(realpathSync(folder)) ? downloaded : null;
  const { commit = '', version: name = '' } = link ?? {};
  const listed = versions.find((version) => version.name === name && version.commit === commit);
  return listed ?? { name, commit, date: '', ...(isVersionName(name) ? {} : { branch: true }) };
}

function describe(root: string, name: string): PackageInfo | undefined {
  const folder = describedFolder(root, name);
  try {
    return folder === null ? undefined : readPackageInfo(folder);
  } catch {
    return undefined; // opening the project tells about it, if it is linked
  }
}

/** What a package that is not in the project would bring with it. */
function needsOf(root: string, name: string): PackageNeed[] {
  const folder = describedFolder(root, name);
  return folder === null ? [] : listNeeds(stateOfFolder(name, folder).needs);
}

/** When a file of a package was last changed. Undefined if that cannot be read. */
async function newestChange(folder: string): Promise<number | undefined> {
  try {
    const { scripts, assets, components, gameScripts } = await packageFiles(folder);
    const files = [...scripts, ...assets, ...components, ...gameScripts, PACKAGE_INFO_FILE].map(
      (path) => join(folder, path),
    );
    const inside = join(folder, EDITOR_FOLDER);
    if (existsSync(inside)) files.push(...readdirSync(inside).map((name) => join(inside, name)));
    const existing = files.filter((file) => existsSync(file));
    const times = await Promise.all(existing.map(async (file) => (await stat(file)).mtimeMs));
    return times.length > 0 ? times.reduce((a, b) => Math.max(a, b)) : undefined;
  } catch {
    return undefined;
  }
}
