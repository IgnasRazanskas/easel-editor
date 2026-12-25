import { existsSync, realpathSync, statSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import {
  fileNameProblem,
  isPackageAsset,
  PACKAGES_FOLDER,
  PUBLIC_FOLDER,
} from '../../shared/project';
import { downloadedProblem, EASEL_API, type LocalPackage } from '../../shared/packages';
import { describeAi } from './package-ai';
import { describeComponents } from './package-components';
import { describeEditorCode } from './package-editor';
import { readPackageInfo } from './package-info';
import { describeNeeds } from './package-problems';
import { packageFiles, packageList } from './template/easel-packages.mjs';

const prefix = PUBLIC_FOLDER + PACKAGES_FOLDER;

/** Only an inventoried path in the current links can address a file outside the project. */
export class PackageIndex {
  readonly files = new Map<string, string>();
  readonly folders = new Map<string, string>();
  readonly packages: LocalPackage[] = [];
  readonly problems: string[] = [];

  async scan(root: string): Promise<void> {
    try {
      this.packages.push(...packageList(root));
      if (!this.packages.length) return;
      if (existsSync(join(root, prefix)))
        throw new Error('Move public/__packages before using linked packages.');
      describeNeeds(root, this.packages);
      await describeComponents(this.packages);
      for (const item of this.packages) {
        const { name, folder, available } = item;
        if (!available || !folder) continue;
        try {
          const base = realpathSync(folder);
          this.describe(item, base);
          if (item.problems) this.problems.push(...item.problems);
          await this.describeEditor(item, base);
          const { scripts, assets, folders } = await packageFiles(base);
          const key = prefix + '/' + name;
          this.folders.set(key, base);
          for (const path of folders) this.folders.set(key + '/' + path, join(base, path));
          for (const path of [...scripts, ...assets])
            this.files.set(key + '/' + path, join(base, path));
        } catch (error) {
          this.problems.push(`Could not read package "${name}". ${(error as Error).message}`);
        }
      }
      this.problems.push(...describeAi(this.packages));
    } catch (error) {
      this.problems.push((error as Error).message);
    }
  }

  /** Adds what a package says about itself. One with a damaged description can still be used. */
  private describe(item: LocalPackage, folder: string): void {
    try {
      const info = readPackageInfo(folder);
      if (info) item.info = info;
    } catch (error) {
      this.problems.push(`Could not describe package "${item.name}". ${(error as Error).message}`);
    }
  }

  /** The package can still be used in the game if its code for the editor is not right. */
  private async describeEditor(item: LocalPackage, folder: string): Promise<void> {
    if ((item.api ?? 1) > EASEL_API) return; // it can expect what this Easel does not have
    try {
      const editor = await describeEditorCode(item, folder);
      if (editor) item.editor = editor;
    } catch (error) {
      const reason = (error as Error).message;
      this.problems.push(`Package "${item.name}" cannot extend the editor. ${reason}`);
    }
  }

  locate(path: string): string | undefined {
    return this.files.get(path) ?? this.folders.get(path);
  }

  /**
   * Where a file of a package is that its code imports. The panel does not list it.
   * @param path As the game has it, such as `public/__packages/tween/src/ease.js`.
   */
  locateModule(path: string): string | undefined {
    if (!path.startsWith(`${prefix}/`)) return undefined;
    const [name = '', ...parts] = path.slice(prefix.length + 1).split('/');
    const folder = this.folders.get(`${prefix}/${name}`);
    if (!folder || parts.some((part) => part.startsWith('.') || part === 'node_modules')) {
      return undefined;
    }
    const file = join(folder, ...parts);
    try {
      const isInside = relative(file, realpathSync(file)) === ''; // no link to somewhere else
      return isInside && statSync(file).isFile() ? file : undefined;
    } catch {
      return undefined; // there is no such file
    }
  }

  /** Permit edits to shared documents, including creating prefabs in existing asset folders. */
  writable(path: string): string {
    const item = this.packages.find(({ name }) => path.startsWith(`${prefix}/${name}/`));
    if (item?.url !== undefined) throw new Error(downloadedProblem(item));
    const parent = this.folders.get(posix.dirname(path));
    const name = posix.basename(path);
    if (
      parent &&
      isPackageAsset(path.slice(PUBLIC_FOLDER.length)) &&
      !fileNameProblem(name) &&
      relative(parent, realpathSync(parent)) === ''
    ) {
      const file = join(parent, name);
      if (
        !existsSync(file) ||
        (this.files.has(path) && relative(file, realpathSync(file)) === '')
      ) {
        return file;
      }
    }
    throw new Error('Choose an existing assets folder of a linked package.');
  }
}
