import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { writeJson } from './json-file';
import { checkNameIsFree, findOnline, isDownload } from './online-packages';
import { PACKAGE_INFO_FILE } from './package-info';
import packageSupport from './template/easel-packages.mjs?raw';
import prefabSupport from 'virtual:easel-prefab-bundle';
import {
  checkPackageFolder,
  checkPackageName,
  packageList,
  packageManifest,
  readLinks,
  readRegistry,
  registryFile,
  type PackageLink,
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
  if (action !== 'locate') checkNameIsFree(name);
  const registry = readRegistry();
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
    const info = { name, displayName: titleOf(name), description: '', version: '0.1.0' };
    writeFileSync(join(path, PACKAGE_INFO_FILE), JSON.stringify(info, null, 2) + '\n', {
      flag: 'wx',
    });
  }
  registry.packages[name] = path;
  writeJson(registryFile(), registry);
}

/** Turns `tween-library` into `Tween Library`. */
function titleOf(name: string): string {
  const words = name.split(/[-_]+/).filter(Boolean);
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

export function linkPackage(root: string, name: string, linked: boolean): string | undefined {
  checkPackageName(name);
  const manifest = readLinks(root);
  let warning;
  if (linked) {
    if (!packageList(root, true).some((item) => item.name === name && item.available)) {
      throw new Error(`Download or locate "${name}" before importing it.`);
    }
    if (existsSync(join(root, 'public/__packages'))) {
      throw new Error('Move public/__packages before using linked packages.');
    }
    warning = ensurePackageSupport(root);
    manifest.packages[name] = linkTo(manifest.packages, name);
  } else {
    delete manifest.packages[name];
  }
  writeJson(join(root, packageManifest), manifest);
  return warning;
}

/** Notes the version that was just downloaded in a project that links the package. */
export function updateLink(root: string, name: string): void {
  const manifest = readLinks(root);
  if (!Object.hasOwn(manifest.packages, name)) return;
  manifest.packages[name] = linkTo(manifest.packages, name);
  writeJson(join(root, packageManifest), manifest);
}

/**
 * Says where a downloaded package came from, so that others can download it too. For a folder of
 * the user it leaves the link as it is, which can still tell others.
 */
function linkTo(links: Readonly<Record<string, PackageLink>>, name: string): PackageLink {
  const folder = readRegistry().packages[name];
  const online = findOnline(name);
  if (folder && online?.downloaded && isDownload(folder)) {
    return { source: 'local', url: online.url, version: online.downloaded.name };
  }
  const link = Object.hasOwn(links, name) ? links[name] : undefined;
  return link ?? { source: 'local' };
}

/** Upgrade the previous Easel template at its extension points. Leave custom configs alone. */
function ensurePackageSupport(root: string): string | undefined {
  const helper = join(root, 'easel-packages.mjs');
  if (!existsSync(helper)) writeFileSync(helper, packageSupport, { flag: 'wx' });
  const prefabs = join(root, '.easel/refresh-prefabs.mjs');
  if (!existsSync(prefabs)) {
    mkdirSync(join(root, '.easel'), { recursive: true });
    writeFileSync(prefabs, prefabSupport, { flag: 'wx' });
  }
  const vite = readdirSync(root).find((name) => /^vite\.config\.[cm]?[jt]s$/.test(name));
  const config = join(root, vite ?? 'vite.config.mjs');
  const plugin = "import { linkedPackages } from './easel-packages.mjs';\n";
  if (!vite) {
    writeFileSync(config, plugin + 'export default { plugins: [linkedPackages()] };\n', {
      flag: 'wx',
    });
    return;
  }
  const source = readFileSync(config, 'utf8');
  if (!source.includes('linkedPackages(')) {
    const marker = 'const plugins = [gameScripts()];';
    if (!source.includes(marker) || !source.includes('virtual:public-scripts')) {
      return (
        'For npm run dev and builds, add linkedPackages() from ./easel-packages.mjs to the plugins in ' +
        vite +
        '. See docs/packages.md for script registration.'
      );
    }
    writeFileSync(
      config,
      plugin + source.replace(marker, 'const plugins = [linkedPackages(), gameScripts()];'),
    );
  }
  const main = join(root, 'src/main.js');
  if (!existsSync(main)) return;
  const code = readFileSync(main, 'utf8');
  if (code.includes('virtual:easel-packages')) return;
  const settings = 'const settings = await readGameSettings();';
  const scripts = 'const scripts = [';
  if (
    !code.includes('virtual:public-scripts') ||
    !code.includes(settings) ||
    !code.includes(scripts)
  ) {
    return 'For automatic package script registration in your custom entry point, see docs/packages.md.';
  }
  writeFileSync(
    main,
    "import { packageImports, packageScripts } from 'virtual:easel-packages';\n" +
      code
        .replace(
          settings,
          settings + '\n  Object.assign(settings.importMap.imports, packageImports);',
        )
        .replace(scripts, scripts + '\n    ...packageScripts,'),
  );
}
