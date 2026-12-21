import { readFileSync, realpathSync, statSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';

// Shared by the editor and Vite. Project files never choose filesystem locations.
export const packageManifest = '.easel/packages.json';
export const packageMount = '__packages';
export function registryFile() {
  return join(process.env.EASEL_USER_DATA_DIR || join(homedir(), '.easel'), 'packages.json');
}

export function checkPackageName(name) {
  if (
    typeof name !== 'string' ||
    !/^[a-z][a-z0-9_-]{0,63}$/.test(name) ||
    ['playcanvas', 'vue', 'vite', 'node_modules'].includes(name)
  ) {
    throw new Error(
      'Use 1–64 lowercase letters, digits, hyphens or underscores, starting with a letter. The names playcanvas, vue, vite and node_modules are reserved.',
    );
  }
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readPackages(file, valid) {
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, packages: {} };
    throw new Error('Cannot read ' + file + '. ' + error.message);
  }
  if (data?.version !== 1 || !record(data.packages)) {
    throw new Error('Invalid or unsupported package list in ' + file);
  }
  for (const [name, value] of Object.entries(data.packages)) {
    checkPackageName(name);
    if (!valid(value)) throw new Error('Invalid or unsupported package "' + name + '" in ' + file);
  }
  return data;
}

export function readRegistry() {
  return readPackages(registryFile(), (path) => typeof path === 'string' && isAbsolute(path));
}

export function readLinks(root) {
  return readPackages(join(root, packageManifest), (link) => link?.source === 'local');
}

function contains(root, folder) {
  const path = relative(root, folder);
  return !isAbsolute(path) && !/^\.\.(?:[\\/]|$)/.test(path);
}

export function checkPackageFolder(root, folder) {
  if (contains(root, folder) || contains(folder, root)) {
    throw new Error('Choose a package folder separate from the project.');
  }
}

export function packageList(root, includeUnused = false) {
  const links = readLinks(root).packages;
  const names = new Set(Object.keys(links));
  if (!includeUnused && !names.size) return [];
  const registry = readRegistry().packages;
  if (includeUnused) for (const name of Object.keys(registry)) names.add(name);
  return [...names].map((name) => {
    const linked = Object.hasOwn(links, name);
    const folder = Object.hasOwn(registry, name) ? registry[name] : null;
    let available = false;
    try {
      if (folder && statSync(folder).isDirectory()) {
        checkPackageFolder(realpathSync(root), realpathSync(folder));
        available = true;
      }
    } catch {
      // The registry can outlive a folder or a removable drive.
    }
    return { name, folder, linked, available };
  });
}

// Only the entry module, scripts and assets belong to a game. Never traverse
// symlinks, hidden paths or dependency installs in a registered folder.
export async function packageFiles(folder) {
  const scripts = [];
  const assets = [];
  const folders = [];
  let entry;
  const visit = async (prefix) => {
    for (const item of await readdir(join(folder, prefix), { withFileTypes: true })) {
      const { name } = item;
      if (name.startsWith('.') || name === 'node_modules' || /[\\:]/.test(name)) continue;
      const path = prefix + name;
      if (item.isDirectory() && (prefix || name === 'scripts' || name === 'assets')) {
        folders.push(path);
        await visit(path + '/');
      } else if (item.isFile()) {
        if (path.startsWith('assets/')) assets.push(path);
        else if (/^index\.(?:[cm]?[jt]s|[jt]sx)$/.test(path)) {
          if (entry) throw new Error('Keep just one index module in ' + folder);
          entry = path;
          scripts.push(path);
        } else if (
          /^scripts\/.+\.(?:[cm]?[jt]s|[jt]sx)$/.test(path) &&
          !/\.(?:d\.[cm]?ts|min\.[cm]?js)$/.test(path)
        ) {
          scripts.push(path);
        }
      }
    }
  };
  await visit('');
  return { entry, scripts: scripts.sort(), assets: assets.sort(), folders: folders.sort() };
}
