import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { readPackageJson } from './package-info';
import { resolveInside } from './paths';
import { packageList } from './template/easel-packages.mjs';
import { toJson } from './typings';

/*
 * What lets a code editor complete the linked packages of a project. They are not in its
 * `node_modules`, so TypeScript would not find them by name.
 */

/** Where TypeScript looks for the types of packages that are not installed. */
const TYPES_FOLDER = 'node_modules/@types';

/** Has a folder of its own there, which is not that of a linked package. */
const ENGINE = 'playcanvas';

const DECLARATIONS = /\.d\.[cm]?ts$/;
const DEFAULT_DECLARATIONS = ['index.d.ts', 'index.d.mts', 'index.d.cts'];
const INDEX = /^index\.(?:[cm]?[jt]s|[jt]sx)$/;

/**
 * Gives a project the types of the packages it links, and takes away those of packages it no longer
 * links. Only writes what changed, so it is cheap enough to do every time the editor gets focus.
 * Failing is no reason to stop anything: the project works without.
 */
export function ensurePackageTypings(root: string): void {
  let packages;
  try {
    packages = packageList(root);
  } catch {
    return; // the lists are damaged, which scanning the project reports
  }
  const linked = new Set(packages.map(({ name }) => name));
  for (const name of typesFolders(root)) {
    if (name !== ENGINE && !linked.has(name)) attempt(() => removeTypings(root, name));
  }
  for (const { name, folder, available } of packages) {
    // Those of a package on a drive that is away for now stay useful.
    if (available && folder) attempt(() => writeTypings(root, name, realpathSync(folder)));
  }
}

function attempt(action: () => void): void {
  try {
    action();
  } catch {
    // It cannot be read or written now. The next time may go better.
  }
}

function typesFolders(root: string): string[] {
  try {
    return readdirSync(join(root, TYPES_FOLDER));
  } catch {
    return [];
  }
}

function writeTypings(root: string, name: string, folder: string): void {
  const target = join(root, TYPES_FOLDER, name);
  if (existsSync(target) && !isFromEasel(target)) return;
  const declarations = declarationFiles(folder);
  const types = declarationEntry(folder, declarations);
  const index = readdirSync(folder).find((file) => INDEX.test(file) && !DECLARATIONS.test(file));
  if (!types && !index) return removeTypings(root, name);

  const sources = types ? declarations : [index!];
  const manifest = {
    name: `@types/${name}`,
    types: types ?? 'index.d.ts',
    // Marks the folder as Easel's to replace and delete.
    easel: true,
    // What it was made from, to see when that changes.
    from: folder,
    files: Object.fromEntries(sources.map((path) => [path, stampOf(join(folder, path))])),
  };
  const contents = toJson(manifest);
  const manifestFile = join(target, 'package.json');
  if (existsSync(join(target, manifest.types)) && readText(manifestFile) === contents) return;

  removeTypings(root, name);
  // One folder at a time, so a project that is gone does not come back.
  for (const path of ['node_modules', TYPES_FOLDER]) {
    if (!existsSync(join(root, path))) mkdirSync(join(root, path));
  }
  mkdirSync(target);
  // First without the files, so a copy that did not finish is known as Easel's and made again.
  writeFileSync(manifestFile, toJson({ name: manifest.name, easel: true }));
  if (types) {
    for (const path of declarations) {
      mkdirSync(dirname(join(target, path)), { recursive: true });
      copyFileSync(join(folder, path), join(target, path));
    }
  } else {
    writeFileSync(join(target, manifest.types), pointTo(join(folder, index!)));
  }
  writeFileSync(manifestFile, contents);
}

/** Only deletes what Easel made. */
function removeTypings(root: string, name: string): void {
  const target = join(root, TYPES_FOLDER, name);
  if (isFromEasel(target)) rmSync(target, { recursive: true, force: true });
}

function isFromEasel(target: string): boolean {
  try {
    return readPackageJson(target)['easel'] === true;
  } catch {
    return false;
  }
}

/**
 * The declaration files of a package, relative to its folder. They are copied, because the
 * `playcanvas` they import has to be that of the project: a package may have none, or another one,
 * whose `Entity` is not the `Entity` of the game.
 */
function declarationFiles(folder: string): string[] {
  const files: string[] = [];
  const visit = (prefix: string): void => {
    for (const entry of readdirSync(join(folder, prefix), { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || path === 'assets')
        continue;
      if (entry.isDirectory()) visit(`${path}/`);
      else if (entry.isFile() && DECLARATIONS.test(path)) files.push(path);
    }
  };
  visit('');
  return files.sort();
}

/** The file that declares what the package exports. Undefined if it only has code. */
function declarationEntry(folder: string, declarations: readonly string[]): string | undefined {
  let named: unknown;
  try {
    const { types, typings } = readPackageJson(folder);
    named = types ?? typings;
  } catch {
    // Scanning the project reports that the file is damaged.
  }
  const file = typeof named === 'string' ? resolveInside(folder, named) : null;
  const path = file && relative(folder, file).replaceAll('\\', '/');
  return [path, ...DEFAULT_DECLARATIONS].find(
    (entry): entry is string => !!entry && declarations.includes(entry),
  );
}

/** Sends the code editor to the code itself, which can tell a lot without declarations. */
function pointTo(index: string): string {
  const path = JSON.stringify(index.replaceAll('\\', '/'));
  const hasDefault = /\bexport\s+default\b|\bas\s+default\b/.test(readFileSync(index, 'utf8'));
  return `export * from ${path};\n${hasDefault ? `export { default } from ${path};\n` : ''}`;
}

function stampOf(file: string): string {
  const { mtimeMs, size } = statSync(file);
  return `${mtimeMs}:${size}`;
}

function readText(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}
