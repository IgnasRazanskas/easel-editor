// Puts scripts of a game together for a program of a package that runs them without a page, such as a
// server. Only what the program needs is in it, so nothing of a browser gets in its way.
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import * as vite from 'vite';
import type { ScriptBundle, ScriptBundleOptions } from '../../shared/script-bundle';
import {
  emptyFunctions,
  findScripts,
  linkedPackages,
  listScripts,
  packageList,
  type ScriptClass,
} from '../projects/template/easel-packages.mjs';
import { isInside } from '../projects/file-changes';
import { gameScripts } from '../projects/template/vite.config.js';
import { findFallbacks } from '../projects/vite-setup';

/** What only pages can use, and Vite would need a plugin of the game for. */
const FOR_PAGES =
  /\.(?:vue|svelte|css|scss|sass|less|styl|pcss|glsl|vert|frag|wgsl)(?:$|\?(?!raw))/;
const ENTRY = '\0easel-script-bundle';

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
  const packages = packageList(root).filter((item) => item.available);
  const own = packages.find((item) => item.name === name);
  const start = own?.folder && resolve(own.folder, entry);
  if (!start || !existsSync(start)) throw new Error(`The package ${name} has no file ${entry}.`);
  const parse = (path: string, code: string) => vite.parseSync(path, code).program;
  const found = await findScripts(await listScripts(root), name, base, parse);
  const scripts = found.flatMap(({ path, classes }) => {
    const usable = classes.filter((item) => item.exported !== null);
    return usable.length > 0 ? [{ path, classes: usable }] : [];
  });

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
      entryPlugin(start, scripts, found, without),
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
  const nameOf = (path: string): string => nameFile(path, root, packages);
  const map = JSON.stringify(nameSources(chunk.map!, place, nameOf, `${name}/`));
  const project = createHash('sha256').update(resolve(root)).digest('hex').slice(0, 16);
  const file = join(folder, project, `${name}.js`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, code);
  await writeFile(`${file}.map`, map);
  return {
    ...{ code, map, file },
    scripts: scripts.flatMap(({ path, classes }) =>
      classes.map((item) => ({ name: item.name, path: nameOf(path) })),
    ),
  };
}

interface ScriptFile {
  path: string;
  classes: ScriptClass[];
}

/**
 * @param scripts Those that it has.
 * @param all With those that others only extend.
 */
function entryPlugin(
  start: string,
  scripts: readonly ScriptFile[],
  all: readonly ScriptFile[],
  without: readonly string[],
): vite.Plugin {
  const files = new Map(all.map((file) => [normalize(file.path), file.classes]));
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
      const path = normalize(id.split('?')[0]!);
      const classes = files.get(path);
      if (without.length === 0 || !classes) return undefined;
      const { program } = vite.parseSync(path, code);
      const ids = classes.map((item) => item.id);
      return { code: emptyFunctions(code, program, without, ids), map: null };
    },
  };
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

/** What people know a file by: its path in the game, or the name of a package and the path in there. */
function nameFile(
  path: string,
  root: string,
  packages: readonly { name: string; folder: string | null }[],
): string {
  for (const { name, folder } of packages) {
    if (isInside(folder!, path)) return `${name}/${normalize(relative(folder!, path))}`;
  }
  if (isInside(root, path)) return normalize(relative(root, path));
  // The engine that comes with Easel, for example. Where that is says nothing about the game.
  return normalize(path).replace(/^.*\/(?=node_modules\/)/, '');
}

/**
 * Names the files, and says which are not of the game.
 * @param place The folder that the sources are relative to, unless they are on another drive.
 * @param own How the files of the package start that the scripts are for.
 */
function nameSources(
  map: { sources: (string | null)[]; mappings: string; names: string[] },
  place: string,
  nameOf: (path: string) => string,
  own: string,
): object {
  const sources = map.sources.map((source) => nameOf(resolve(place, source ?? ENTRY)));
  const isForeign = (path: string): boolean =>
    path.startsWith(own) || path.includes('node_modules/') || path.endsWith(ENTRY);
  return {
    version: 3,
    sources,
    names: map.names,
    mappings: map.mappings,
    ignoreList: sources.flatMap((path, index) => (isForeign(path) ? [index] : [])),
  };
}
