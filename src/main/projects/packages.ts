import { mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { writeJson } from './json-file';
import {
  checkPackageFolder,
  checkPackageName,
  packageList,
  packageManifest,
  readLinks,
  readRegistry,
  registryFile,
} from './template/easel-packages.mjs';

/** Folder arguments come only from the native folder picker. */
export function registerPackage(
  root: string,
  name: string,
  folder: string,
  action: 'create' | 'register' | 'locate',
): void {
  checkPackageName(name);
  if (!isAbsolute(folder)) throw new Error('Choose an absolute package folder.');
  const registry = readRegistry();
  if (action !== 'locate' && Object.hasOwn(registry.packages, name)) {
    throw new Error(`"${name}" is registered already. Use Locate to change its folder.`);
  }
  checkPackageFolder(root, folder);
  if (action === 'create') mkdirSync(folder, { recursive: true });
  const path = realpathSync(folder);
  checkPackageFolder(realpathSync(root), path);
  const files = readdirSync(path);
  const duplicate = Object.entries(registry.packages).find(
    ([key, value]) => key !== name && relative(value, path) === '',
  );
  if (duplicate) throw new Error(`This folder is registered as "${duplicate[0]}".`);
  if (action === 'create') {
    if (files.length) throw new Error('Choose a new or empty folder for the package.');
    mkdirSync(join(path, 'assets'));
    mkdirSync(join(path, 'scripts'));
    writeFileSync(
      join(path, 'index.js'),
      '// Export the public API of this package here.\nexport {};\n',
      { flag: 'wx' },
    );
  }
  registry.packages[name] = path;
  writeJson(registryFile(), registry);
}

export function linkPackage(root: string, name: string, linked: boolean): void {
  checkPackageName(name);
  const manifest = readLinks(root);
  if (linked) {
    if (!packageList(root, true).some((item) => item.name === name && item.available)) {
      throw new Error(`Locate the folder of "${name}" before adding it.`);
    }
    manifest.packages[name] ??= { source: 'local' };
  } else {
    delete manifest.packages[name];
  }
  writeJson(join(root, packageManifest), manifest);
}
