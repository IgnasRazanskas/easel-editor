// Puts scripts of a game together for a program of a package that runs them without a page, such as a
// server. Only what the program needs is in it, so nothing of a browser gets in its way.
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import * as vite from 'vite';
import type { ESTree } from 'vite';
import type { ScriptBundle, ScriptBundleOptions } from '../../shared/script-bundle';
import { linkedPackages, packageFiles, packageList } from '../projects/template/easel-packages.mjs';
import { gameScripts } from '../projects/template/vite.config.js';
import { findFallbacks } from '../projects/vite-setup';

const SCRIPT = /\.[cm]?[jt]sx?$/;
const DECLARATION = /\.d\.[cm]?ts$/;
/** What only pages can use, and Vite would need a plugin of the game for. */
const FOR_PAGES =
  /\.(?:vue|svelte|css|scss|sass|less|styl|pcss|glsl|vert|frag|wgsl)(?:$|\?(?!raw))/;
const ENTRY = '\0easel-script-bundle';

/** A class at the top level of a file, which can be imported. */
interface FoundClass {
  name: string;
  /** What imports call it, or null if it is not exported. */
  exported: string | null;
  base: string;
}

interface ScriptFile {
  path: string;
  classes: FoundClass[];
  /** What the file imports, by the names it has there. */
  imports: Map<string, { from: string; name: string }>;
}

/**
 * @param root The folder of the project.
 * @param name The package that asks for it, which the project links.
 * @param folder For what is made, with a folder in it for each project.
 */
export async function bundleScripts(
  root: string,
  name: string,
  { entry, extends: base, without = [], mode = 'build' }: ScriptBundleOptions,
  folder: string,
): Promise<ScriptBundle> {
  const own = packageList(root).find((item) => item.name === name && item.available);
  const start = own?.folder && resolve(own.folder, entry);
  if (!start || !existsSync(start)) throw new Error(`The package ${name} has no file ${entry}.`);
  const scripts = await findScripts(root, name, base);
  const files = new Set(scripts.map(({ path }) => normalize(path)));

  const { engine, alias } = findFallbacks(root, 'build');
  const engineFolder = engine ?? findEngine(root);
  const config = await readConfig(root);
  const building = vite.build({
    configFile: false,
    root,
    mode: mode === 'play' ? 'development' : 'production',
    logLevel: 'silent',
    publicDir: false,
    define: {
      ...config.define,
      'import.meta.env.DEV': JSON.stringify(mode === 'play'),
      'import.meta.env.PROD': JSON.stringify(mode !== 'play'),
    },
    resolve: {
      ...config.resolve,
      alias: [
        { find: new RegExp(`^${name}$`), replacement: start },
        // The files of the engine and not all of it, so that only what scripts use gets in.
        {
          find: /^playcanvas$/,
          replacement: join(engineFolder, 'build/playcanvas/src/index.js'),
        },
        ...listAliases(config.resolve?.alias),
        ...alias,
      ],
    },
    plugins: [
      // It would add the assets of packages.
      { ...linkedPackages(() => import('virtual:easel-prefab-sync')), buildStart: undefined },
      gameScripts(),
      entryPlugin(start, scripts, files, without),
    ],
    build: {
      write: false,
      minify: false,
      sourcemap: 'hidden',
      target: 'esnext',
      copyPublicDir: false,
      rolldownOptions: {
        input: ENTRY,
        output: { format: 'iife', keepNames: true, codeSplitting: false },
        // Modules that nothing uses are left out with what they would do.
        treeshake: { moduleSideEffects: (id) => id === ENTRY },
        // Only what does not run can ask for something that the entry does not have.
        shimMissingExports: true,
      },
    },
  });
  const result = await building.catch((error: Error) => {
    // Vite writes for terminals.
    throw new Error(stripVTControlCharacters(error.message), { cause: error });
  });
  const chunk = [result].flat().flatMap((one) => ('output' in one ? one.output : []))[0];
  if (chunk?.type !== 'chunk') throw new Error('Vite made no file of the scripts.');
  const missing = chunk.imports[0];
  if (missing !== undefined) {
    throw new Error(
      `A script uses “${missing}” of the import map of the game, which only pages have. Install it with npm instead.`,
    );
  }
  const place = dirname(join(root, 'dist', chunk.fileName));
  const { code } = chunk;
  const map = JSON.stringify(nameSources(chunk.map!, place, root, name, own.folder!));
  const project = createHash('sha256').update(resolve(root)).digest('hex').slice(0, 16);
  const file = join(folder, project, `${name}.js`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, code);
  await writeFile(`${file}.map`, map);
  return {
    ...{ code, map, file },
    scripts: scripts.flatMap(({ path, classes }) =>
      classes.map((item) => ({ name: item.name, path: nameFile(path, root) })),
    ),
  };
}

// --- Which scripts ----------------------------------------------------------------------------

/** The files with classes that extend one of a package, directly or through others. */
async function findScripts(root: string, name: string, base: string): Promise<ScriptFile[]> {
  const files: ScriptFile[] = [];
  for (const path of await listScripts(root)) {
    const code = await readFile(path, 'utf8');
    if (/\bclass\b[^{]*\bextends\b/.test(code)) files.push(readScript(path, code));
  }
  // By their names alone. One too many does no harm, as the program looks at the classes too.
  const known = new Set<string>();
  const isKnown = ({ imports }: ScriptFile, text: string): boolean => {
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
  return files
    .map((file) => ({
      ...file,
      classes: file.classes.filter((item) => item.exported !== null && isKnown(file, item.base)),
    }))
    .filter(({ classes }) => classes.length > 0);
}

/** The files that games load scripts from, and vite.config.js knows. */
async function listScripts(root: string): Promise<string[]> {
  const paths: string[] = [];
  for (const { folder, available } of packageList(root)) {
    if (!available || !folder) continue;
    const { scripts } = await packageFiles(folder);
    paths.push(...scripts.map((path) => join(folder, path)));
  }
  const folder = join(root, 'src/scripts');
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isFile()) paths.push(join(entry.parentPath, entry.name));
  }
  return paths.filter((path) => SCRIPT.test(path) && !DECLARATION.test(path)).sort();
}

function readScript(path: string, code: string): ScriptFile {
  const file: ScriptFile = { path, classes: [], imports: new Map() };
  const { program } = vite.parseSync(path, code);
  const exported = new Map<string, string>();
  const add = (node: ESTree.Node, as: string | null): void => {
    if (node.type !== 'ClassDeclaration' || !node.superClass) return;
    const { start, end } = node.superClass;
    const name = node.id?.name ?? basename(path).replace(SCRIPT, '');
    file.classes.push({ name, exported: as, base: code.slice(start, end).replace(/\s/g, '') });
  };
  for (const node of program.body) {
    if (node.type === 'ImportDeclaration') {
      for (const one of node.specifiers) {
        const name =
          one.type === 'ImportSpecifier'
            ? textOf(one.imported)
            : one.type === 'ImportDefaultSpecifier'
              ? 'default'
              : '*';
        file.imports.set(one.local.name, { from: node.source.value, name });
      }
    } else if (node.type === 'ExportDefaultDeclaration') {
      add(node.declaration, 'default');
    } else if (node.type === 'ExportNamedDeclaration') {
      if (node.declaration) add(node.declaration, 'id' in node.declaration ? nameOf(node) : null);
      for (const one of node.specifiers) exported.set(textOf(one.local), textOf(one.exported));
    } else {
      add(node, null);
    }
  }
  for (const item of file.classes) item.exported ??= exported.get(item.name) ?? null;
  return file;
}

const textOf = (node: ESTree.ModuleExportName): string =>
  node.type === 'Literal' ? node.value : node.name;

function nameOf({ declaration }: ESTree.ExportNamedDeclaration): string | null {
  return declaration?.type === 'ClassDeclaration' ? (declaration.id?.name ?? null) : null;
}

// --- What is in them ----------------------------------------------------------------------------

function entryPlugin(
  start: string,
  scripts: readonly ScriptFile[],
  files: ReadonlySet<string>,
  without: readonly string[],
): vite.Plugin {
  const classes = scripts.flatMap(({ path, classes }, index) => ({
    path,
    index,
    names: classes.map((item) => `script${index}[${JSON.stringify(item.exported)}]`),
  }));
  return {
    name: 'easel-script-bundle',
    enforce: 'pre',
    resolveId: (id) => (id === ENTRY ? id : undefined),
    load(id) {
      if (FOR_PAGES.test(id)) return { code: 'export default undefined;', moduleType: 'js' };
      if (id !== ENTRY) return undefined;
      return [
        `import { start } from ${JSON.stringify(start)};`,
        ...classes.map(
          ({ path, index }) => `import * as script${index} from ${JSON.stringify(path)};`,
        ),
        `start([${classes.flatMap(({ names }) => names).join(', ')}]);`,
      ].join('\n');
    },
    // After that of linked packages, which writes the tags of comments into the classes.
    transform(code, id) {
      if (without.length === 0 || !files.has(normalize(id.split('?')[0]!))) return undefined;
      const lang = /\.[cm]?ts$/.test(id) ? 'ts' : 'js';
      return { code: emptyFunctions(code, this.parse(code, { lang }), without), map: null };
    },
  };
}

/** Leaves out what is in some functions of classes. Everything else stays in its place. */
export function emptyFunctions(
  code: string,
  program: ESTree.Program,
  without: readonly string[],
): string {
  const tags = new Set(without.filter((name) => name.startsWith('@')).map((name) => name.slice(1)));
  const names = without
    .filter((name) => !name.startsWith('@'))
    .map((name) => name.split('*').map((part) => part.replace(/[$]/g, '\\$&')));
  const isName = names.length
    ? new RegExp(`^(?:${names.map((parts) => parts.join('[\\w$]+')).join('|')})$`)
    : null;
  let result = '';
  let end = 0;
  for (const node of program.body) {
    const type = 'declaration' in node && node.declaration ? node.declaration : node;
    if (type.type !== 'ClassDeclaration' || !type.superClass) continue;
    const tagged = taggedFunctions(type, code, tags);
    for (const member of type.body.body) {
      if (member.type !== 'MethodDefinition' || member.static || member.computed) continue;
      const { key, value } = member;
      const name =
        key.type === 'Identifier' ? key.name : key.type === 'Literal' ? String(key.value) : '';
      if (!value.body || !(tagged.has(name) || isName?.test(name))) continue;
      const { start, end: last } = value.body;
      result += code.slice(end, start + 1);
      // As long as before, so that every other place is still right.
      result += code.slice(start + 1, last - 1).replace(/[^\r\n]/g, ' ');
      end = last - 1;
    }
  }
  return result + code.slice(end);
}

/** The functions that have one of the tags, as `easel-packages.mjs` wrote them into the class. */
function taggedFunctions(
  { body }: ESTree.Class,
  code: string,
  tags: ReadonlySet<string>,
): Set<string> {
  const found = new Set<string>();
  for (const member of body.body) {
    if (member.type !== 'PropertyDefinition' || !member.static || !member.value) continue;
    if (!('name' in member.key) || member.key.name !== 'scriptTags') continue;
    const { start, end } = member.value;
    const list = JSON.parse(code.slice(start, end)) as { name: string; tags: object }[];
    for (const { name, tags: own } of list) {
      if (Object.keys(own).some((tag) => tags.has(tag))) found.add(name);
    }
  }
  return found;
}

// --- Vite ---------------------------------------------------------------------------------------

/** What the project's config says about names, so that its scripts find the same files. */
async function readConfig(root: string): Promise<Pick<vite.UserConfig, 'resolve' | 'define'>> {
  const env = { command: 'build', mode: 'production' } as const;
  // Play and the build say what is wrong with it.
  const found = await vite.loadConfigFromFile(env, undefined, root, 'silent').catch(() => null);
  const { resolve, define } = found?.config ?? {};
  return { ...(resolve && { resolve }), ...(define && { define }) };
}

function listAliases(alias: vite.AliasOptions | undefined): vite.Alias[] {
  if (Array.isArray(alias)) return [...(alias as readonly vite.Alias[])];
  return Object.entries(alias ?? {}).map(([find, replacement]) => ({
    find,
    replacement: replacement as string,
  }));
}

function findEngine(root: string): string {
  for (let folder = root; ; folder = dirname(folder)) {
    const engine = join(folder, 'node_modules/playcanvas');
    if (existsSync(engine) || dirname(folder) === folder) return engine;
  }
}

const normalize = (path: string): string => path.replaceAll('\\', '/');

function nameFile(path: string, root: string): string {
  return normalize(relative(root, path));
}

/**
 * Names the files as people know them, and says which are none of theirs.
 * @param place The folder that the sources are relative to.
 */
function nameSources(
  map: { sources: (string | null)[]; mappings: string; names: string[] },
  place: string,
  root: string,
  name: string,
  folder: string,
): object {
  const sources = map.sources.map((source) => {
    const path = resolve(place, source ?? ENTRY);
    const own = nameFile(path, folder);
    return own.startsWith('..') ? nameFile(path, root) : `${name}/${own}`;
  });
  const isForeign = (path: string): boolean =>
    path.startsWith(`${name}/`) || path.includes('node_modules/') || path.endsWith(ENTRY);
  return {
    version: 3,
    sources,
    names: map.names,
    mappings: map.mappings,
    ignoreList: sources.flatMap((path, index) => (isForeign(path) ? [index] : [])),
  };
}
