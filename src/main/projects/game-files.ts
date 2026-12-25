import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import prefabSupport from 'virtual:easel-prefab-bundle';
import manifest from '../../../package.json';
import { FORMER_PARTS } from '../../shared/former-parts';
import { isRecord } from '../../shared/records';
import history from './game-files-history.json';
import { readJson, writeJson } from './json-file';
import { gameApi } from './template/easel-packages.mjs';

/*
 * A game has copies of files of Easel, so that it runs without Easel. They stay as they are until
 * something needs newer ones.
 */

const TEMPLATE = './template/';

const templateFiles = import.meta.glob<string>(
  ['./template/easel-packages.mjs', './template/easel-packages.d.mts', './template/src/easel/*'],
  { query: '?raw', import: 'default', eager: true },
);

/** Reads the packages of a game for Vite. The types next to it are not in every game. */
export const PACKAGE_HELPER = 'easel-packages.mjs';
const HELPER_TYPES = 'easel-packages.d.mts';
/** Brings prefabs of packages up to date for Vite. It is made of the rules of the editor. */
const PREFAB_HELPER = '.easel/refresh-prefabs.mjs';
/** Has the version of the API for packages that the files next to it are for. */
const API_FILE = 'src/easel/api.json';
/** Starts the parts of the runtime. */
const STARTUP_FILE = 'src/easel/startup.js';
const RUNTIME = Object.keys(templateFiles)
  .map((path) => path.slice(TEMPLATE.length))
  .filter((path) => path.startsWith('src/easel/') && path !== API_FILE);
/** What the runtime imports. Games of before it had physics do not have all of it. */
const RUNTIME_DEPENDENCIES = ['playcanvas', '@dimforge/rapier3d-compat'] as const;

/** The files of a game that a newer one of Easel would replace, relative to its folder. */
export interface OutdatedFiles {
  files: string[];
  /** Those among them that someone changed. */
  changed: string[];
  /** Whether they have the runtime of the game, and not just what reads its packages. */
  hasRuntime: boolean;
}

/**
 * Finds out which files of a game a package needs newer.
 * @param api The version of the API that the package needs. Without one, any runtime will do.
 * @param packages The names of the packages that the game gets. A runtime from when one of them was a
 *   part of it would do the same a second time.
 */
export function checkGameFiles(
  root: string,
  api = 1,
  packages: readonly string[] = [],
): OutdatedFiles {
  const parts = FORMER_PARTS.filter((part) => packages.includes(part.package));
  // Scripts can import these. The others that the part had are not used by anything then.
  const modules = parts.flatMap((part) =>
    part.modules.filter((path) => existsSync(join(root, path))),
  );
  const startup = read(join(root, STARTUP_FILE)) ?? '';
  if (api <= gameApi(root) && !parts.some((part) => startup.includes(part.startup))) {
    const helpers = checkPackageHelper(root);
    const { files, changed } = check(root, modules);
    return {
      files: [...helpers.files, ...files],
      changed: [...helpers.changed, ...changed],
      hasRuntime: false,
    };
  }
  const helpers = [PACKAGE_HELPER, HELPER_TYPES, PREFAB_HELPER];
  // The number comes last, so that it is only there if everything else is.
  return { ...check(root, [...helpers, ...RUNTIME, ...modules, API_FILE]), hasRuntime: true };
}

/** Finds out whether a game reads its packages like this Easel does. */
export function checkPackageHelper(root: string): OutdatedFiles {
  return check(root, [
    PACKAGE_HELPER,
    ...(existsSync(join(root, HELPER_TYPES)) ? [HELPER_TYPES] : []),
  ]);
}

function check(root: string, paths: readonly string[]): OutdatedFiles {
  const files: string[] = [];
  const changed: string[] = [];
  for (const path of paths) {
    const existing = read(join(root, path));
    if (existing !== null && codeOf(existing) === codeOf(contentsOf(path))) continue;
    files.push(path);
    if (existing !== null && isChanged(path, existing)) changed.push(path);
  }
  return { files, changed, hasRuntime: false };
}

/**
 * Whether a file is none that Easel ever wrote. Nobody can tell for the one that is generated, so
 * {@link updateGameFiles} keeps that in the trash.
 */
function isChanged(path: string, contents: string): boolean {
  if (path === PREFAB_HELPER) return false;
  const known = (history as Record<string, string[]>)[path] ?? [];
  return !known.includes(codeOf(contents));
}

/**
 * @param trash Gets the files that may have something in them that is nowhere else.
 * @returns A message for the user about something that is left to do.
 */
export async function updateGameFiles(
  root: string,
  { files, changed, hasRuntime }: OutdatedFiles,
  trash: (path: string) => Promise<void>,
): Promise<string | undefined> {
  for (const path of files) {
    const file = join(root, path);
    const isUnique = changed.includes(path) || path === PREFAB_HELPER;
    if (isUnique && existsSync(file)) await trash(file);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contentsOf(path));
  }
  const added = hasRuntime ? addDependencies(root) : [];
  if (added.length === 0) return undefined;
  return `Run npm install in the project: its newer Easel files use ${added.join(' and ')}.`;
}

/** Adds what the runtime imports to the `package.json` of a game that does not have it. */
function addDependencies(root: string): string[] {
  const file = join(root, 'package.json');
  const data = readJson(file);
  if (!isRecord(data)) return []; // the game cannot be built either way
  const { dependencies = {}, devDependencies = {} } = data;
  if (!isRecord(dependencies) || !isRecord(devDependencies)) return [];
  const missing = RUNTIME_DEPENDENCIES.filter(
    (name) => !(name in dependencies) && !(name in devDependencies),
  );
  if (missing.length === 0) return [];
  const added = missing.map((name) => [name, manifest.dependencies[name]] as const);
  writeJson(file, { ...data, dependencies: { ...dependencies, ...Object.fromEntries(added) } });
  return missing;
}

function contentsOf(path: string): string {
  if (path === PREFAB_HELPER) return prefabSupport;
  const former = FORMER_PARTS.find(({ modules }) => modules.includes(path));
  if (former) {
    const { package: name, title } = former;
    // The types of a package are declared with `export =`, which `export *` would pass nothing on of.
    const code = path.endsWith('.d.ts')
      ? `import all = require('${name}');\nexport = all;\n`
      : `export * from '${name}';\n`;
    return `// ${title} is a package now. Import it from '${name}' in new code.\n${code}`;
  }
  return templateFiles[TEMPLATE + path] ?? '';
}

function read(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** The same with the line endings of any system. Like in scripts/game-files-history.mjs. */
export function codeOf(text: string): string {
  return createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex').slice(0, 16);
}
