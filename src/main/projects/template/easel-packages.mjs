import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Shared by the editor and Vite. Project files never choose filesystem locations.
export const packageManifest = '.easel/packages.json';
export const packageMount = '__packages';
/** The newest version of the API for packages that this file knows. The game has its own number. */
export const packageApi = 2;
export function registryFile() {
  return join(process.env.EASEL_USER_DATA_DIR || join(homedir(), '.easel'), 'packages.json');
}
/** Folders that the user works on instead of a version of a package, each for one project. */
export function ownFoldersFile() {
  return join(dirname(registryFile()), 'package-folders.json');
}
/** Has the versions of online packages, each of which any number of projects can use. */
export function versionsFolder() {
  return join(dirname(registryFile()), 'package-versions');
}
/**
 * Where the files of a version are. It follows from what the project says, so there is no list to
 * keep, and no name in a project can lead elsewhere. Easel only puts versions there that it checked.
 */
export function versionFolder(url, commit) {
  const name = (url.split('/').pop() ?? '').replace(/\.git$/, '').replace(/[^\w-]+/g, '-');
  const code = createHash('sha256').update(url).digest('hex').slice(0, 10);
  return join(versionsFolder(), name.slice(0, 40) + '-' + code, commit.slice(0, 12));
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

function readList(file, key) {
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, [key]: {} };
    throw new Error('Cannot read ' + file + '. ' + error.message, { cause: error });
  }
  if (data?.version !== 1 || !record(data[key])) {
    throw new Error('Invalid or unsupported package list in ' + file);
  }
  return data;
}

function checkPackages(file, packages, valid) {
  for (const [name, value] of Object.entries(packages)) {
    checkPackageName(name);
    if (!valid(value)) throw new Error('Invalid or unsupported package "' + name + '" in ' + file);
  }
}

function readPackages(file, valid) {
  const data = readList(file, 'packages');
  checkPackages(file, data.packages, valid);
  return data;
}

const isFolder = (path) => typeof path === 'string' && isAbsolute(path);

export function readRegistry() {
  return readPackages(registryFile(), isFolder);
}

/** With `commit`, a link says which version it uses. `version` is only its name, for people. */
const isLink = (link) =>
  link?.source === 'local' &&
  (link.commit === undefined ||
    (typeof link.url === 'string' &&
      typeof link.commit === 'string' &&
      /^[0-9a-f]{40,64}$/.test(link.commit)));

export function readLinks(root) {
  return readPackages(join(root, packageManifest), isLink);
}

export function readOwnFolders() {
  const file = ownFoldersFile();
  const data = readList(file, 'projects');
  for (const folders of Object.values(data.projects)) {
    checkPackages(file, record(folders) ? folders : { '': null }, isFolder);
  }
  return data;
}

/** The key of a project in that list. The drive letter of its path can have another case. */
export function ownFoldersKey(root, { projects }) {
  const keys = Object.keys(projects);
  if (!keys.length) return undefined;
  const path = realpathSync(root);
  return keys.find((key) => relative(key, path) === '');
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

/**
 * The packages of a project, each with the folder that counts: one that the user works on for this
 * project, or else the version that the project says, or else the one copy of this computer.
 */
export function packageList(root, includeUnused = false) {
  const links = readLinks(root).packages;
  const names = new Set(Object.keys(links));
  if (!includeUnused && !names.size) return [];
  const registry = readRegistry().packages;
  if (includeUnused) for (const name of Object.keys(registry)) names.add(name);
  const own = readOwnFolders();
  const ownFolders = own.projects[ownFoldersKey(root, own)] ?? {};
  return [...names].map((name) => {
    const linked = Object.hasOwn(links, name);
    const isOwn = linked && Object.hasOwn(ownFolders, name);
    const link = linked && !isOwn && links[name].commit ? links[name] : undefined;
    const shared = Object.hasOwn(registry, name) ? registry[name] : null;
    const chosen = isOwn ? ownFolders[name] : shared;
    const folder = link ? versionFolder(link.url, link.commit) : chosen;
    let available = false;
    try {
      if (folder && statSync(folder).isDirectory()) {
        checkPackageFolder(realpathSync(root), realpathSync(folder));
        available = true;
      }
    } catch {
      // The registry can outlive a folder or a removable drive.
    }
    return {
      name,
      // A version that was not downloaded has no folder that anyone could look at.
      folder: link && !available ? null : folder,
      linked,
      available,
      ...(isOwn ? { own: true } : {}),
      ...(link ? { url: link.url } : {}),
    };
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

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

/** The version of the API for packages that the files in `src/easel` of a game have. */
export function gameApi(root) {
  return Number(readJson(join(root, 'src/easel/api.json'))?.api) || 1;
}

/** What a package needs. Easel tells its author about mistakes, which are left out here. */
function packageNeeds(name, folder) {
  const info = readJson(join(folder, 'package.json'));
  const { api, dependencies } = record(info?.easel) ? info.easel : {};
  return {
    title: typeof info?.displayName === 'string' ? info.displayName : name,
    api: Number(api) || 1,
    packages: Object.entries(record(dependencies) ? dependencies : {})
      .filter(([, need]) => record(need) && need.optional !== true)
      .map(([other]) => other),
  };
}

const virtual = 'virtual:easel-packages';
const mime = {
  '.json': 'application/json',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.ttf': 'font/ttf',
  '.css': 'text/css',
  '.txt': 'text/plain',
};
const normalize = (path) => path.replaceAll('\\', '/');
const fsUrl = (file) => '@fs/' + encodeURI(file).replaceAll('#', '%23').replaceAll('?', '%3F');

const isDocument = (path) => /\.(?:prefab|scene)\.json$/.test(path);

// Scenes store full instances. Apply the same rules as opening the project in
// Easel, in memory, so a change elsewhere never requires resaving every game.
async function refreshPrefabs(root, assets, play) {
  if (![...assets.keys()].some((path) => path.endsWith('.prefab.json'))) return new Map();
  const helper = pathToFileURL(join(root, '.easel/refresh-prefabs.mjs')).href;
  const { packageDocuments } = await (play ? play() : import(helper));
  const files = [];
  for (const [path, file] of assets) {
    if (isDocument(path)) files.push({ path, contents: await readFile(file, 'utf8') });
  }
  const folder = join(root, 'public');
  if (existsSync(folder)) {
    for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !isDocument(entry.name)) continue;
      const file = join(entry.parentPath, entry.name);
      const path = normalize(relative(folder, file));
      if (path.split('/').some((name) => name.startsWith('.') || name === 'node_modules')) continue;
      files.push({ path, contents: await readFile(file, 'utf8') });
    }
  }
  return packageDocuments(files);
}

/** The same Vite plugin in Play, npm run dev and vite build. */
export function linkedPackages(play) {
  const modules = new Map();
  const assets = new Map();
  const entries = new Map();
  const folders = [];
  let root;
  let base;
  let building;
  return {
    name: 'easel-linked-packages',
    enforce: 'pre',
    // Play provides this plugin itself, including for games without a config.
    apply(config) {
      return !!play || !config.plugins?.some((p) => p?.name === 'easel-play');
    },
    async config(config, { command, isPreview }) {
      if (isPreview) return;
      root = resolve(config.root || '.');
      building = command === 'build';
      modules.clear();
      assets.clear();
      entries.clear();
      folders.length = 0;
      const packages = packageList(root);
      if (!packages.length) return;
      if (existsSync(join(root, 'public', packageMount))) {
        throw new Error('Move public/' + packageMount + ' before using linked packages.');
      }
      for (const { name, folder, available } of packages) {
        if (!available) {
          const { version = '' } = readLinks(root).packages[name];
          throw new Error(
            'Missing package "' +
              [name, version].join(' ').trim() +
              '". Use Download or Locate in Easel’s Package Manager.',
          );
        }
        const path = normalize(realpathSync(folder));
        const { title, api, packages: needed } = packageNeeds(name, path);
        const missing = needed.find((other) => !packages.some((item) => item.name === other));
        if (missing) {
          throw new Error(
            title +
              ' needs the package "' +
              missing +
              '", which is not in this project. Easel’s Package Manager can add it.',
          );
        }
        if (play && api > packageApi) throw new Error(title + ' needs a newer Easel.');
        if (!play && api > Math.min(packageApi, gameApi(root))) {
          throw new Error(
            title +
              ' needs newer Easel files in this project. Easel’s Package Manager can update them.',
          );
        }
        folders.push(path);
        const files = await packageFiles(path);
        const prefix = packageMount + '/' + name + '/';
        for (const file of files.scripts) modules.set(prefix + file, path + '/' + file);
        for (const file of files.assets) assets.set(prefix + file, path + '/' + file);
        if (files.entry) entries.set(name, path + '/' + files.entry);
      }
      return {
        resolve: { dedupe: ['playcanvas'] },
        optimizeDeps: { exclude: [...entries.keys()] },
      };
    },
    configResolved(config) {
      base = config.base;
      // Grant access to individual files, never a common ancestor of different drives.
      config.server.fs.allow.push(...modules.values());
    },
    configureServer(server) {
      const lists = [join(root, packageManifest), registryFile(), ownFoldersFile()].map(normalize);
      let refreshed;
      server.watcher.add([...lists, ...folders]);
      server.watcher.on('all', (event, file) => {
        const path = normalize(file);
        if (isDocument(path)) refreshed = undefined;
        if (
          lists.includes(path) ||
          (['add', 'unlink'].includes(event) &&
            folders.some((folder) => path.startsWith(folder + '/')))
        ) {
          void server.restart();
        }
      });
      server.middlewares.use(async (req, res, next) => {
        const path = req.url?.split('?')[0];
        if (!folders.length || !path?.startsWith(base)) return next();
        let key;
        try {
          key = decodeURIComponent(path.slice(base.length));
        } catch {
          res.statusCode = 400;
          return res.end();
        }
        if (isDocument(key)) {
          let updates;
          try {
            refreshed ??= refreshPrefabs(root, assets, play);
            updates = await refreshed;
          } catch (error) {
            return next(error);
          }
          if (updates.has(key)) {
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            return res.end(updates.get(key));
          }
        }
        if (!key.startsWith(packageMount + '/')) return next();
        const file = assets.get(key);
        if (!file) {
          res.statusCode = 404;
          return res.end();
        }
        // Vite's static /@fs/ middleware strips Windows drive letters. Stream
        // only exact entries from the inventory, never paths supplied by a URL.
        res.setHeader(
          'Content-Type',
          mime[extname(file).toLowerCase()] ?? 'application/octet-stream',
        );
        res.setHeader('Cache-Control', 'no-store');
        const stream = createReadStream(file);
        stream.on('error', () => {
          if (!res.headersSent) res.statusCode = 404;
          res.end();
        });
        res.on('close', () => stream.destroy());
        stream.pipe(res);
      });
    },
    resolveId(id) {
      if (id === virtual) return id;
      return entries.get(id) ?? modules.get(id);
    },
    async buildStart() {
      if (!building) return;
      const refreshed = await refreshPrefabs(root, assets);
      for (const [fileName, source] of refreshed) {
        this.emitFile({ type: 'asset', fileName, source });
      }
      for (const [fileName, file] of assets) {
        this.addWatchFile(file);
        if (!refreshed.has(fileName))
          this.emitFile({ type: 'asset', fileName, source: await readFile(file) });
      }
      // Public .mjs files bypass Vite. Give their import map an entry in the same graph.
      for (const [name, id] of entries) {
        const fileName = packageMount + '/' + name + '/index.js';
        this.emitFile({ type: 'chunk', id, fileName, preserveSignature: 'strict' });
      }
    },
    load(id) {
      if (id !== virtual) return;
      const imports = Object.fromEntries(
        [...entries].map(([name, file]) => [
          name,
          base + (building ? packageMount + '/' + name + '/index.js' : fsUrl(file)),
        ]),
      );
      const scripts = [...modules.keys()].map(
        (path) =>
          '{ path: ' +
          JSON.stringify('public/' + path) +
          ', load: () => import(' +
          JSON.stringify(path) +
          ') }',
      );
      return (
        'export const packageImports = ' +
        JSON.stringify(imports) +
        '; export const packageScripts = [' +
        scripts.join(',') +
        '];'
      );
    },
  };
}
