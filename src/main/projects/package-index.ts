import { existsSync, realpathSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import {
  fileNameProblem,
  isPackageAsset,
  PACKAGES_FOLDER,
  PUBLIC_FOLDER,
  type LocalPackage,
} from '../../shared/project';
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
      for (const item of this.packages) {
        const { name, folder, available } = item;
        if (!available || !folder) continue;
        try {
          const base = realpathSync(folder);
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
    } catch (error) {
      this.problems.push((error as Error).message);
    }
  }

  locate(path: string): string | undefined {
    return this.files.get(path) ?? this.folders.get(path);
  }

  /** Permit edits to shared documents, including creating prefabs in existing asset folders. */
  writable(path: string): string {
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
