import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/*
 * What lets a code editor complete the PlayCanvas API in a project. The editors that matter here
 * (Visual Studio Code, and the ones built on it) use the TypeScript language service for
 * JavaScript, TypeScript and Vue files, which finds the types that `playcanvas` ships with in
 * `node_modules` and reads this file to know how the project is built. Play runs a game without
 * `npm install`, so Easel also supplies those types to a project that does not have them yet.
 */

const { resolve: resolvePackage } = createRequire(__filename);

/**
 * Where the engine's types go in a project without the engine. TypeScript looks here for the types
 * of a package that is not installed. Relative to the project.
 */
export const ENGINE_TYPES_FOLDER = 'node_modules/@types/playcanvas';

/** Files that tell a code editor how a project is built. Any of them is the user's own choice. */
const CONFIG_FILES = ['tsconfig.json', 'jsconfig.json'];

/** Where new projects, and projects that had none, get it. Relative to the project. */
export const TSCONFIG_FILE = 'tsconfig.json';

/** Where Visual Studio Code and the editors built on it look for what to suggest installing. */
export const RECOMMENDED_EXTENSIONS_FILE = '.vscode/extensions.json';

/**
 * How the code of a project is built, which is what Vite does: modules for a bundler, the browser's
 * API, and the types of `import.meta.glob` and the like. Scripts are checked for what they can
 * complete only; set `checkJs` to `true` to also have the editor report type errors in JavaScript.
 */
export const TSCONFIG = {
  compilerOptions: {
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'bundler',
    lib: ['ES2022', 'DOM', 'DOM.Iterable'],
    types: ['vite/client'],
    allowJs: true,
    checkJs: false,
    resolveJsonModule: true,
    skipLibCheck: true,
    noEmit: true,
  },
  include: ['src'],
} as const;

/**
 * Extensions for the files that code editors cannot read without one: Vue single-file components
 * and shaders. A person is asked once whether to install them.
 */
export const RECOMMENDED_EXTENSIONS = {
  recommendations: ['Vue.volar', 'slevesque.shader'],
} as const;

export function toJson(data: object): string {
  return `${JSON.stringify(data, null, 2)}\n`;
}

/**
 * Gives a project without an installed `playcanvas` the types of the engine Easel comes with, which
 * hold the documentation of the API too. There is no code among them, so Play and Vite do not take
 * them for the engine, and a code editor prefers the package once `npm install` has run.
 * @returns True if they were written. False if the project has the engine or these types already,
 *   has types of its own in their place, or cannot be written to.
 */
export async function ensureEngineTypings(root: string): Promise<boolean> {
  if (hasEngine(root)) return false;
  try {
    const build = dirname(resolvePackage('playcanvas'));
    const engine = JSON.parse(await readFile(join(build, '../package.json'), 'utf8')) as {
      version: string;
    };
    const manifest = toJson({
      name: '@types/playcanvas',
      version: engine.version,
      types: 'index.d.ts',
      // Marks the folder as Easel's to replace, when it comes with a newer engine.
      easel: true,
    });
    const manifestFile = join(root, ENGINE_TYPES_FOLDER, 'package.json');
    const typesFile = join(root, ENGINE_TYPES_FOLDER, 'index.d.ts');
    const existing = await readFile(manifestFile, 'utf8').catch(() => null);
    if (existing !== null) {
      if (existing === manifest && existsSync(typesFile)) return false;
      if ((JSON.parse(existing) as { easel?: unknown }).easel !== true) return false;
    }
    // One folder at a time, so a project that is gone does not come back.
    let folder = root;
    for (const name of ENGINE_TYPES_FOLDER.split('/')) {
      folder = join(folder, name);
      await mkdir(folder).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error;
      });
    }
    await copyFile(join(build, 'playcanvas.d.ts'), typesFile);
    // Last, so a copy that did not finish is made again.
    await writeFile(manifestFile, manifest, 'utf8');
    return true;
  } catch {
    return false;
  }
}

/** Whether `playcanvas` is installed for a project, found the way Play finds it. */
function hasEngine(folder: string): boolean {
  if (existsSync(join(folder, 'node_modules/playcanvas/package.json'))) return true;
  const parent = dirname(folder);
  return parent !== folder && hasEngine(parent);
}

/**
 * Makes a code editor complete the PlayCanvas API in a project: supplies the engine's types if it
 * is not installed, and writes a `tsconfig.json` unless it has a `tsconfig.json` or `jsconfig.json`
 * already, which is left as it is.
 * @returns True if the `tsconfig.json` was written. False if there was a configuration, or the
 *   folder cannot be written to, which is no reason to stop the editor from opening.
 */
export async function ensureTypings(root: string): Promise<boolean> {
  await ensureEngineTypings(root);
  if (CONFIG_FILES.some((name) => existsSync(join(root, name)))) return false;
  try {
    // Not over a file that appeared in the meantime, and not in a folder that is gone.
    await writeFile(join(root, TSCONFIG_FILE), toJson(TSCONFIG), { encoding: 'utf8', flag: 'wx' });
    return true;
  } catch {
    return false;
  }
}
