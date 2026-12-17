import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/*
 * What lets a code editor complete the PlayCanvas API in a project. The editors that matter here
 * (Visual Studio Code, and the ones built on it) use the TypeScript language service for
 * JavaScript, TypeScript and Vue files, which finds the types that `playcanvas` ships with in
 * `node_modules` and reads this file to know how the project is built.
 */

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
 * Gives a project the `tsconfig.json` that makes a code editor complete the PlayCanvas API, unless
 * it has a `tsconfig.json` or `jsconfig.json` already, which is left as it is.
 * @returns True if the file was written. False if there was one, or the folder cannot be written
 *   to, which is no reason to stop the editor from opening.
 */
export async function ensureTypings(root: string): Promise<boolean> {
  if (CONFIG_FILES.some((name) => existsSync(join(root, name)))) return false;
  try {
    // Not over a file that appeared in the meantime, and not in a folder that is gone.
    await writeFile(join(root, TSCONFIG_FILE), toJson(TSCONFIG), { encoding: 'utf8', flag: 'wx' });
    return true;
  } catch {
    return false;
  }
}
