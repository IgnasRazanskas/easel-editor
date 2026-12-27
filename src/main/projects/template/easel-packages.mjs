import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Shared by the editor and Vite. Project files never choose filesystem locations.
export const packageManifest = '.easel/packages.json';
export const packageMount = '__packages';
/** The newest version of the API for packages that this file knows. The game has its own number. */
export const packageApi = 8;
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

const isIndex = (name) => /^index\.(?:[cm]?[jt]s|[jt]sx)$/.test(name);
const isCode = (path) =>
  /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path) && !/\.(?:d\.[cm]?ts|min\.[cm]?js)$/.test(path);

// Only the entry module, scripts, assets, components and game code belong to a game. Never
// traverse symlinks, hidden paths or dependency installs in a registered folder.
export async function packageFiles(folder) {
  const scripts = [];
  const assets = [];
  const folders = [];
  const components = [];
  const gameScripts = [];
  let entry;
  let gameEntry;
  // Packages from before there was an API can have folders of these names for something else.
  const hasParts = packageNeeds('', folder).api > 1;
  const visit = async (prefix) => {
    for (const item of await readdir(join(folder, prefix), { withFileTypes: true })) {
      const { name } = item;
      if (name.startsWith('.') || name === 'node_modules' || /[\\:]/.test(name)) continue;
      const path = prefix + name;
      const [part] = path.split('/');
      const isShown = part === 'scripts' || part === 'assets';
      if (item.isDirectory()) {
        if (isShown) folders.push(path);
        if (isShown || (hasParts && (path === 'components' || part === 'game'))) {
          await visit(path + '/');
        }
      } else if (item.isFile()) {
        if (part === 'assets') assets.push(path);
        else if (path.startsWith('scripts/')) {
          if (isCode(path)) scripts.push(path);
        } else if (path.startsWith('components/')) {
          if (name.endsWith('.json')) components.push(path);
        } else if (path.startsWith('game/')) {
          if (isCode(path)) gameScripts.push(path);
          if (prefix === 'game/' && isIndex(name)) {
            if (gameEntry) throw new Error('Keep just one index module in ' + join(folder, 'game'));
            gameEntry = path;
          }
        } else if (isIndex(path)) {
          if (entry) throw new Error('Keep just one index module in ' + folder);
          entry = path;
          scripts.push(path);
        }
      }
    }
  };
  await visit('');
  for (const list of [scripts, assets, folders, components, gameScripts]) list.sort();
  return { entry, scripts, assets, folders, components, gameEntry, gameScripts };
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
  const { api, dependencies, prepare, scriptTags } = record(info?.easel) ? info.easel : {};
  const needs = Object.entries(record(dependencies) ? dependencies : {}).filter(([, need]) =>
    record(need),
  );
  return {
    title: typeof info?.displayName === 'string' ? info.displayName : name,
    version: typeof info?.version === 'string' ? info.version : '',
    api: Number(api) || 1,
    packages: needs.filter(([, need]) => need.optional !== true).map(([other]) => other),
    /** Those too that it only works with. */
    others: needs.map(([other]) => other),
    /** Its module that runs before npm run dev and builds. */
    prepare: isPrepareModule(prepare) ? prepare : undefined,
    scriptTags: Array.isArray(scriptTags) ? scriptTags.filter(isScriptTag) : [],
  };
}

/** What a package can look for in the comments of scripts, such as `server` for `@server`. */
export function isScriptTag(name) {
  return (
    typeof name === 'string' &&
    /^[a-z][a-zA-Z0-9-]{0,31}$/.test(name) &&
    !['attribute', 'interface', 'param', 'type'].includes(name)
  );
}

/** A path in the package, such as `prepare.js`. */
export function isPrepareModule(path) {
  return (
    typeof path === 'string' &&
    /^(?!\.\.?\/)[\w-][\w./-]*\.m?js$/.test(path) &&
    !path.includes('..')
  );
}

/**
 * Whether the user lets a package run programs on this computer. Easel asks about that when the package
 * is imported, and remembers where it came from: see docs/packages.md of Easel.
 * @param folder Its real path.
 */
function mayRunPrograms(name, url, folder) {
  const user = dirname(registryFile());
  const read = (file) => {
    const { packages } = readJson(join(user, file)) ?? {};
    return record(packages) ? packages : {};
  };
  const sources = [url];
  if (!url) {
    sources.push(folder);
    // The one copy of an online package that this computer has.
    const downloads = join(user, 'package-downloads');
    if (existsSync(downloads) && contains(realpathSync(downloads), folder)) {
      sources.push(read('online-packages.json')[name]?.url);
    }
  }
  return Object.entries(read('editor-packages.json')).some(
    ([key, given]) =>
      (key === name || key.startsWith(name + ' ')) &&
      given?.allowed === true &&
      Array.isArray(given.can) &&
      given.can.includes('programs') &&
      typeof given.source === 'string' &&
      sources.includes(given.source),
  );
}

/**
 * Lets packages make files that the game needs, such as compiled code. Play does not call this, as
 * they do it with their code for the editor there.
 * @returns What they leave out of the scripts of the game: `extends` and `without` as for
 * {@link findScripts} and {@link emptyFunctions}, with the name of the package.
 */
async function preparePackages(packages, { root, command, log, warn }) {
  const all = packages.map(({ name, path }) => ({ name, folder: path }));
  const leftOut = [];
  for (const { name, title, url, path, module } of packages) {
    if (!module) continue;
    if (!mayRunPrograms(name, url, realpathSync(path))) {
      warn(
        title +
          ' did not prepare anything, because it may not run programs on this computer. Allow in Editor… in Easel’s Package Manager changes that.',
      );
      continue;
    }
    try {
      const { prepare } = await import(pathToFileURL(join(path, module)).href);
      const say = (message) => title + ': ' + message;
      const answer = await prepare({
        ...{ root, command, packages: all },
        log: (message) => log(say(message)),
        warn: (message) => warn(say(message)),
      });
      if (!answer?.without) continue;
      const { extends: base, without } = answer;
      const isRight = typeof base === 'string' && Array.isArray(without);
      if (!isRight || !without.every((one) => typeof one === 'string')) {
        throw new Error(
          'Its prepare has to return { extends: "Bot", without: ["think"] }, or nothing.',
        );
      }
      leftOut.push({ name, base, without });
    } catch (error) {
      const message = title + ': ' + (error?.message ?? error);
      if (command === 'build') throw new Error(message, { cause: error });
      warn(message); // the rest of the game still works
    }
  }
  return leftOut;
}

/** Packages start after those that they need or work with, and otherwise by name. */
function inStartOrder(packages) {
  const sorted = new Set();
  const visited = new Set(); // Easel refuses packages that need each other, but lists can be edited
  const visit = (item) => {
    if (!item || visited.has(item)) return;
    visited.add(item);
    for (const name of [...item.needs].sort()) visit(packages.find((other) => other.name === name));
    sorted.add(item);
  };
  for (const item of [...packages].sort((a, b) => (a.name < b.name ? -1 : 1))) visit(item);
  return [...sorted];
}

/**
 * Writes what the comments of scripts say with the tags of packages into their classes, as
 * `static scriptTags`, so that packages can read it while the game runs. The lines stay the same.
 * @param {ReadonlySet<string>} known The tags to look for.
 */
export function addScriptTags(code, known, parse) {
  if (!/\bclass\b[^{]*\bextends\b/.test(code)) return;
  let program;
  try {
    program = parse(code);
  } catch {
    return; // Vite says it better
  }
  let result = '';
  let end = 0;
  for (const node of program.body) {
    const type = node.declaration ?? node;
    if (type.type !== 'ClassDeclaration' || !type.superClass) continue;
    const members = [];
    let last = type.body.start + 1;
    for (const member of type.body.body) {
      // The parser leaves comments out, but there is nothing else between two members.
      const comments = code.slice(last, member.start).match(/\/\*[^]*?\*\/|\/\/.*/g) ?? [];
      const lines = comments
        .filter((text) => text.startsWith('/**'))
        .map((text) => text.slice(2, -2));
      last = member.end;
      const found = readMember(member, lines.join('\n'), code, known);
      if (found) members.push(found);
    }
    const at = type.body.start + 1;
    result += code.slice(end, at) + ' static scriptTags = ' + JSON.stringify(members) + ';';
    end = at;
  }
  return end ? result + code.slice(end) : undefined;
}

/** What a member of a class says with tags, or nothing if it has none. */
function readMember(member, comment, code, known) {
  const tags = {};
  for (const line of comment.split('\n')) {
    const [, text = ''] = /^[\s*]*(@.*)$/.exec(line) ?? [];
    for (const part of text.split(/\s(?=@\w)/)) {
      const [, tag, value] = /^@([\w-]+)\s*(.*)$/.exec(part.trim()) ?? [];
      if (known.has(tag)) tags[tag] = value;
    }
  }
  const { type, key, value, computed } = member;
  if (!Object.keys(tags).length || !key || computed) return;
  if (value?.type === 'TSEmptyBodyFunctionExpression') return; // another way to call the next one
  const isFunction = type === 'MethodDefinition' && member.kind === 'method';
  return {
    name: (key.type === 'PrivateIdentifier' ? '#' : '') + (key.name ?? key.value),
    kind: isFunction ? 'function' : type === 'PropertyDefinition' ? 'field' : 'accessor',
    ...(member.static && { static: true }),
    tags,
    ...(isFunction && { parameters: readParameters(value.params, comment, code) }),
  };
}

const literalType = (node) =>
  node?.type === 'UnaryExpression' ? literalType(node.argument) : typeof node?.value;

/** What a function takes, by its types in TypeScript or by `@param {number} seat`. */
function readParameters(params, comment, code) {
  return params.map((param) => {
    const rest = param.type === 'RestElement';
    const target = param.argument ?? param.left ?? param;
    const { name = '' } = target; // a pattern such as { x, y } has none
    const annotation = (rest ? param : target).typeAnnotation?.typeAnnotation;
    const named =
      '@param\\s+\\{(.*?)(=?)\\}\\s+(\\[?)' + name.replaceAll('$', '\\$') + '(?![\\w$])';
    const documented = name && new RegExp(named).exec(comment);
    let type = annotation && code.slice(annotation.start, annotation.end).replace(/\s+/g, ' ');
    type ??= documented?.[1];
    const given = literalType(param.right);
    if (['number', 'string', 'boolean'].includes(given)) type ??= given;
    const optional = !!(param.right || target.optional || documented?.[2] || documented?.[3]);
    return { name, type, ...(optional && { optional }), ...(rest && { rest }) };
  });
}

// --- Scripts that extend a class of a package, and what is left out of them -----------------------

const isScript = (path) => /\.[cm]?[jt]sx?$/.test(path) && !/\.d\.[cm]?ts$/.test(path);
/** The same for each way to write a path. Windows does not tell `F:` from `f:`. */
const keyOf = (path) =>
  process.platform === 'win32' ? normalize(path).toLowerCase() : normalize(path);

/** The files that games load scripts from: those in `src/scripts`, and in `scripts` of packages. */
export async function listScripts(root) {
  const paths = [];
  for (const { folder, available } of packageList(root)) {
    if (!available || !folder) continue;
    const { scripts, gameScripts } = await packageFiles(folder);
    paths.push(...[...scripts, ...gameScripts].map((path) => join(folder, path)));
  }
  const folder = join(root, 'src/scripts');
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isFile()) paths.push(join(entry.parentPath, entry.name));
  }
  return paths.filter(isScript).sort();
}

/**
 * The files with classes that extend one of a package, directly or through others.
 * @param {readonly string[]} paths Where to look.
 * @param {string} name The package.
 * @param {string} base The name of the class.
 * @param parse Gives the program in a file, by its path and code.
 */
export async function findScripts(paths, name, base, parse) {
  const files = [];
  for (const path of paths) {
    const code = await readFile(path, 'utf8');
    if (/\bclass\b[^{]*\bextends\b/.test(code)) files.push(readClasses(path, code, parse));
  }
  // By their names alone. One too many does no harm, as the package looks at the classes too.
  const known = new Set();
  const isKnown = ({ imports }, text) => {
    const [first = '', member] = text.split('.');
    const from = imports.get(first);
    if (from?.from === name) return (member ?? from.name) === base;
    return known.has(member ?? (from && from.name !== 'default' ? from.name : first));
  };
  let count = -1;
  while (known.size > count) {
    count = known.size;
    for (const file of files) {
      for (const item of file.classes) if (isKnown(file, item.base)) known.add(item.name);
    }
  }
  return files.flatMap((file) => {
    const classes = file.classes.filter((item) => isKnown(file, item.base));
    return classes.length ? [{ path: file.path, classes }] : [];
  });
}

const textOf = (node) => (node.type === 'Literal' ? node.value : node.name);

/** The classes at the top level of a file, and what it imports, by the names it has there. */
function readClasses(path, code, parse) {
  const classes = [];
  const imports = new Map();
  const exported = new Map();
  const add = (node, as) => {
    if (node?.type !== 'ClassDeclaration' || !node.superClass) return;
    const { start, end } = node.superClass;
    const id = node.id?.name ?? null;
    const name = id ?? basename(path).replace(/\.\w+$/, '');
    classes.push({ name, id, exported: as, base: code.slice(start, end).replace(/\s/g, '') });
  };
  for (const node of parse(path, code).body) {
    if (node.type === 'ImportDeclaration') {
      for (const one of node.specifiers) {
        const isNamed = one.type === 'ImportSpecifier';
        const other = one.type === 'ImportDefaultSpecifier' ? 'default' : '*';
        const name = isNamed ? textOf(one.imported) : other;
        imports.set(one.local.name, { from: node.source.value, name });
      }
    } else if (node.type === 'ExportDefaultDeclaration') {
      add(node.declaration, 'default');
    } else if (node.type === 'ExportNamedDeclaration') {
      add(node.declaration, node.declaration?.id?.name ?? null);
      for (const one of node.specifiers) exported.set(textOf(one.local), textOf(one.exported));
    } else {
      add(node, null);
    }
  }
  for (const item of classes) item.exported ??= exported.get(item.name) ?? null;
  return { path, classes, imports };
}

/** The classes of a program with one of these names. Null stands for one without. */
const classesIn = (program, ids) =>
  program.body
    .map((node) => node.declaration ?? node)
    .filter((node) => node.type === 'ClassDeclaration' && ids.includes(node.id?.name ?? null));

/**
 * Leaves out what is in some functions of classes. Everything else stays in its place.
 * @param {readonly string[]} without Names of functions, with `*` for any text, or tags with `@`.
 * @param {readonly (string | null)[]} ids The names of the classes, null for one without.
 */
export function emptyFunctions(code, program, without, ids) {
  const tags = without.filter((name) => name.startsWith('@')).map((name) => name.slice(1));
  const names = without
    .filter((name) => !name.startsWith('@'))
    .map((name) => name.replaceAll('$', '\\$').replaceAll('*', '[\\w$]+'));
  const isName = new RegExp('^(?:' + names.join('|') + ')$');
  let result = '';
  let end = 0;
  for (const type of classesIn(program, ids)) {
    const tagged = taggedFunctions(type, code, tags);
    for (const member of type.body.body) {
      if (member.type !== 'MethodDefinition' || member.static || member.computed) continue;
      const { key, value } = member;
      const name = (key.type === 'PrivateIdentifier' ? '#' : '') + (key.name ?? key.value);
      if (!value.body || !(tagged.has(name) || (names.length && isName.test(name)))) continue;
      const { start, end: last } = value.body;
      result += code.slice(end, start + 1);
      // As long as before, so that every other place is still right.
      result += code.slice(start + 1, last - 1).replace(/[^\r\n]/g, ' ');
      end = last - 1;
    }
  }
  return result + code.slice(end);
}

/** The functions that have one of the tags, as {@link addScriptTags} wrote them into the class. */
function taggedFunctions({ body }, code, tags) {
  const found = new Set();
  for (const { type, static: isStatic, key, value } of body.body) {
    if (type !== 'PropertyDefinition' || !isStatic || key.name !== 'scriptTags' || !value) continue;
    for (const { name, tags: own } of JSON.parse(code.slice(value.start, value.end))) {
      if (tags.some((tag) => tag in own)) found.add(name);
    }
  }
  return found;
}

/** Empties functions of classes, and writes into these which. The lines stay the same. */
function leaveOut(code, { without, ids }, parse) {
  const program = parse(code);
  const emptied = emptyFunctions(code, program, without, ids);
  let result = '';
  let end = 0;
  for (const { body } of classesIn(program, ids)) {
    const at = body.start + 1;
    result += emptied.slice(end, at) + ' static leftOut = ' + JSON.stringify(without) + ';';
    end = at;
  }
  return result + emptied.slice(end);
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
  '.wasm': 'application/wasm',
};
const normalize = (path) => path.replaceAll('\\', '/');
const fsUrl = (file) => '@fs/' + encodeURI(file).replaceAll('#', '%23').replaceAll('?', '%3F');

/** What the parser has to expect in a script. */
const langOf = (path) => (/x$/.test(path) ? 'tsx' : /ts$/.test(path) ? 'ts' : 'js');

const isDocument = (path) => /\.(?:prefab|scene)\.json$/.test(path);

/**
 * The rules of the editor, which import the engine, so they are only loaded if needed.
 * @param lent Those of Easel itself, in Play and in builds of a game without an installed engine.
 */
function loadRules(root, lent) {
  return lent ? lent() : import(pathToFileURL(join(root, '.easel/refresh-prefabs.mjs')).href);
}

/** Reads the types of components of a package, with only what a game needs of them. */
async function readTypes(name, path, files, root, lent) {
  if (!files.length) return { types: [], problems: [] };
  const { readComponentTypes } = await loadRules(root, lent);
  const { types, problems } = readComponentTypes(
    name,
    await Promise.all(
      files.map(async (file) => ({
        path: file,
        contents: await readFile(join(path, file), 'utf8'),
      })),
    ),
  );
  return { types, problems };
}

const forGame = ({ name, type, array, default: value, was, required, schema }) => ({
  ...{ name, type, array, default: value, was, required },
  schema: schema?.map(forGame),
});

// Scenes store full instances. Apply the same rules as opening the project in
// Easel, in memory, so a change elsewhere never requires resaving every game.
async function refreshPrefabs(root, assets, types, lent) {
  if (![...assets.keys()].some((path) => path.endsWith('.prefab.json'))) return new Map();
  const { packageDocuments } = await loadRules(root, lent);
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
  return packageDocuments(files, types);
}

/** The same Vite plugin in Play, npm run dev and vite build. */
export function linkedPackages(play) {
  const modules = new Map();
  const assets = new Map();
  const entries = new Map();
  /** The code that runs when the game starts, and what it can import. */
  const gameModules = new Map();
  const folders = [];
  const scriptTags = new Set();
  /** What packages leave out of a build, and of which files with which classes. */
  let leftOut = [];
  const emptied = new Map();
  /** The code of these files as it was, which can name files that the game needs. */
  const codeLeftOut = [];
  /** Those with components or code that runs when the game starts, in the order to start them. */
  let started = [];
  let warnings = [];
  let root;
  let base;
  let building;
  let lent = play;
  const allTypes = () => started.flatMap(({ types }) => types);
  return {
    name: 'easel-linked-packages',
    enforce: 'pre',
    // For Build Game of Easel.
    api: { codeLeftOut },
    // Play provides this plugin itself, including for games without a config.
    apply(config) {
      return !!play || !config.plugins?.some((p) => p?.name === 'easel-play');
    },
    async config(config, { command, isPreview }) {
      if (isPreview) return;
      root = resolve(config.root || '.');
      building = command === 'build';
      const plugins = (config.plugins ?? []).flat(Infinity);
      lent ??= plugins.find((plugin) => plugin?.api?.packageRules)?.api.packageRules;
      modules.clear();
      assets.clear();
      entries.clear();
      gameModules.clear();
      scriptTags.clear();
      leftOut = [];
      folders.length = 0;
      started = [];
      warnings = [];
      const packages = packageList(root);
      const order = [];
      const prepared = [];
      if (!packages.length) return;
      if (existsSync(join(root, 'public', packageMount))) {
        throw new Error('Move public/' + packageMount + ' before using linked packages.');
      }
      for (const { name, folder, available, url } of packages) {
        if (!available) {
          const { version = '' } = readLinks(root).packages[name];
          throw new Error(
            'Missing package "' +
              [name, version].join(' ').trim() +
              '". Use Download or Locate in Easel’s Package Manager.',
          );
        }
        const path = normalize(realpathSync(folder));
        const about = packageNeeds(name, path);
        const { title, version, api, packages: needed, others } = about;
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
        for (const file of files.gameScripts) gameModules.set(prefix + file, path + '/' + file);
        const { types, problems } = await readTypes(name, path, files.components, root, lent);
        warnings.push(...problems.map((problem) => title + ': ' + problem));
        if (types.length || files.gameEntry) {
          const entry = files.gameEntry && prefix + files.gameEntry;
          started.push({ name, title, version, needs: needed, types, entry });
        }
        order.push({ name, needs: others });
        prepared.push({ name, title, url, path, module: about.prepare });
        for (const tag of about.scriptTags) scriptTags.add(tag);
      }
      const names = inStartOrder(order).map((item) => item.name);
      if (!play) {
        const isQuiet = config.logLevel && config.logLevel !== 'info';
        prepared.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
        leftOut = await preparePackages(prepared, {
          ...{ root, command },
          log: (message) => !isQuiet && console.log(message),
          warn: (message) => warnings.push(message),
        });
      }
      started.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
      return {
        resolve: { dedupe: ['playcanvas'] },
        optimizeDeps: { exclude: [...entries.keys()] },
      };
    },
    configResolved(config) {
      base = config.base;
      // Grant access to individual files, never a common ancestor of different drives.
      config.server.fs.allow.push(...modules.values(), ...gameModules.values());
      for (const warning of warnings) config.logger.warn(warning);
    },
    configureServer(server) {
      const lists = [join(root, packageManifest), registryFile(), ownFoldersFile()].map(normalize);
      let refreshed;
      server.watcher.add([...lists, ...folders]);
      server.watcher.on('all', (event, file) => {
        const path = normalize(file);
        if (isDocument(path)) refreshed = undefined;
        const folder = folders.find((folder) => path.startsWith(folder + '/'));
        const inside = folder && path.slice(folder.length + 1);
        if (
          lists.includes(path) ||
          (folder && ['add', 'unlink'].includes(event)) ||
          /^(?:package|components\/[^/]+)\.json$/.test(inside)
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
            refreshed ??= refreshPrefabs(root, assets, allTypes(), lent);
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
      // For import.meta.glob in a package on another drive than the game, Vite writes ../../C:/game/….
      const [, onDrive] = /^\.[./]*\/([a-z]:\/.*)$/i.exec(id) ?? [];
      return onDrive ?? entries.get(id) ?? modules.get(id) ?? gameModules.get(id);
    },
    async buildStart() {
      if (!building) return;
      emptied.clear();
      codeLeftOut.length = 0;
      const scripts = leftOut.length ? await listScripts(root) : [];
      for (const { name, base, without } of leftOut) {
        const parse = (path, code) => {
          try {
            return this.parse(code, { lang: langOf(path) });
          } catch {
            return { body: [] }; // Vite says it better
          }
        };
        for (const { path, classes } of await findScripts(scripts, name, base, parse)) {
          // As Vite names it.
          const key = keyOf(realpathSync(path));
          const parts = emptied.get(key) ?? [];
          emptied.set(key, [...parts, { without, ids: classes.map(({ id }) => id) }]);
        }
      }
      const refreshed = await refreshPrefabs(root, assets, allTypes(), lent);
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
    transform(code, id) {
      const [file] = id.split('?');
      if (!isScript(file) || file.includes('/node_modules/')) return;
      const parse = (text) => this.parse(text, { lang: langOf(file) });
      let changed = scriptTags.size ? addScriptTags(code, scriptTags, parse) : undefined;
      const parts = emptied.get(keyOf(file)) ?? [];
      if (parts.length) codeLeftOut.push(code);
      for (const part of parts) changed = leaveOut(changed ?? code, part, parse);
      return changed && { code: changed, map: null };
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
      // Not scripts: with `package`, these are for src/easel/package-runtime.js.
      for (const { name, title, version, needs, types, entry } of started) {
        const components = types.map(({ type, property, fields }) => {
          return { type, property, fields: fields.map(forGame) };
        });
        const about = { package: { name, title, version }, needs, components };
        const path = 'public/' + (entry ?? packageMount + '/' + name + '/components');
        scripts.push(
          '{ path: ' +
            JSON.stringify(path) +
            ', ...' +
            JSON.stringify(about) +
            (entry ? ', load: () => import(' + JSON.stringify(entry) + ')' : '') +
            ' }',
        );
      }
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
