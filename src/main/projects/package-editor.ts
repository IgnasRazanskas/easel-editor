import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import editorTypes from '../../renderer/src/extensions/editor-api.ts?raw';
import { EDITOR_MODULES } from '../../shared/editor-modules';
import {
  USES_WITHOUT_CODE,
  type LocalPackage,
  type PackageEditorCode,
  type PackageUse,
} from '../../shared/packages';
import { editorPermission } from './editor-trust';
import starterCode from './editor-starter.js?raw';
import { EDITOR_FOLDER, PACKAGE_INFO_FILE, readPackageJson } from './package-info';
import { readPackageNeeds } from './package-needs';
import { resolveInside } from './paths';
import { packageFiles } from './template/easel-packages.mjs';

const ENTRY = /^index\.(?:[cm]?[jt]s|[jt]sx)$/;

/** The module with which a package extends the editor. Null if it does not. */
export function editorEntry(folder: string): string | null {
  const inside = join(folder, EDITOR_FOLDER);
  if (!existsSync(inside)) return null;
  const entries = readdirSync(inside).filter((name) => ENTRY.test(name));
  const [entry] = entries;
  if (entry === undefined) return null;
  if (entries.length > 1) throw new Error(`Use one index module in ${EDITOR_FOLDER}/.`);
  const file = realpathSync(join(inside, entry));
  if (resolveInside(realpathSync(folder), file) === null) {
    throw new Error(`${EDITOR_FOLDER}/${entry} leads out of the package.`);
  }
  return file;
}

/** What a package brings to the editor that the user has to allow. Null if there is nothing. */
export function editorWishes(folder: string): { hasCode: boolean; uses: PackageUse[] } | null {
  if (editorEntry(folder) !== null) {
    const { uses = [] } = readPackageNeeds(readPackageJson(folder));
    return { hasCode: true, uses };
  }
  const uses = usesOf(folder).filter((use) => USES_WITHOUT_CODE.includes(use));
  return uses.length > 0 ? { hasCode: false, uses } : null;
}

/** What a package lists in `easel.uses`. Nothing for a damaged one. */
export function usesOf(folder: string): PackageUse[] {
  try {
    return readPackageNeeds(readPackageJson(folder)).uses ?? [];
  } catch {
    return [];
  }
}

/** What there is to know of what {@link editorWishes} finds. Undefined if that is nothing. */
export async function describeEditorCode(
  item: Pick<LocalPackage, 'name' | 'url'>,
  folder: string,
): Promise<PackageEditorCode | undefined> {
  const wishes = editorWishes(folder);
  if (!wishes) return undefined;
  const permission = editorPermission(item, folder, wishes.uses, wishes.hasCode);
  if (!wishes.hasCode) return { version: '', noCode: true, ...permission };
  return { version: await stampOf(folder), ...permission };
}

/** Changes when the editor code does, or other code of the package, which it can import. */
async function stampOf(folder: string): Promise<string> {
  const { entry, scripts } = await packageFiles(folder);
  const inside = join(folder, EDITOR_FOLDER);
  const all = await readdir(inside, { recursive: true, withFileTypes: true });
  const files = all
    .filter((file) => file.isFile())
    .map((file) => join(file.parentPath, file.name))
    .filter((file) => !/[\\/](?:node_modules|\.[^\\/]*)(?:[\\/]|$)/.test(file.slice(inside.length)))
    .concat([...(entry ? [entry] : []), ...scripts, PACKAGE_INFO_FILE].map((p) => join(folder, p)));
  const hash = createHash('sha256');
  for (const file of [...new Set(files)].sort()) {
    const stats = await stat(file).catch(() => null);
    if (stats) hash.update(`${file}\n${stats.size}\n${stats.mtimeMs}\n`);
  }
  return hash.digest('hex').slice(0, 16);
}

/**
 * Bundles the editor code of a package into one module for the editor, with what it imports from
 * its own files. Rejects with a message for the user if that does not work.
 */
export async function bundleEditorCode(folder: string): Promise<string> {
  const entry = editorEntry(folder);
  if (entry === null) throw new Error(`There is no index module in ${EDITOR_FOLDER}/.`);
  // Vite would set it to `production`, and the games that Play serves from this process with it.
  process.env['NODE_ENV'] ??= 'development';
  const { build } = await import('vite');
  let result;
  try {
    result = await build({
      root: folder,
      // Nothing of the package runs in this process, not even a configuration of its tools.
      configFile: false,
      envDir: false,
      css: { postcss: {} },
      publicDir: false,
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [editorModules()],
      build: {
        write: false,
        minify: false,
        sourcemap: 'inline',
        target: 'esnext',
        rolldownOptions: { output: { codeSplitting: false } },
        lib: { entry, formats: ['es'], fileName: 'index' },
      },
    });
  } catch (error) {
    throw new Error(problemOf(error, folder), { cause: error });
  }
  const files = (Array.isArray(result) ? result : [result]).flatMap((bundle) =>
    'output' in bundle ? bundle.output : [],
  );
  const code = files.flatMap((file) => (file.type === 'chunk' ? [file.code] : [])).join('\n');
  const css = files
    .flatMap((file) =>
      file.type === 'asset' && file.fileName.endsWith('.css') ? [String(file.source)] : [],
    )
    .join('\n');
  // The editor adds the styles to its page, and takes them away with the package.
  return css ? `export const ${EDITOR_MODULES.styles} = ${JSON.stringify(css)};\n${code}` : code;
}

interface BuildError {
  message: string;
  loc?: { file?: string; line: number };
}

/**
 * The first thing that is wrong with the code, in one line and with its place in the package. The
 * messages of Vite are about its configuration, which packages do not have.
 */
function problemOf(error: unknown, folder: string): string {
  const { errors = [] } = error as { errors?: BuildError[] };
  const { message, loc } = errors[0] ?? (error as Error & BuildError);
  // Some messages have paths from the folder that Easel runs in, such as `../../maps/editor/a.js`.
  const shorten = (text: string): string =>
    [folder, realpathSync(folder)]
      .flatMap((path) => [path, relative(process.cwd(), path)])
      .filter((path) => path !== '')
      .map((path) => new RegExp(`(?<![\\w./-])${escapeRegExp(path.replaceAll('\\', '/'))}/`, 'g'))
      .reduce((rest, path) => rest.replace(path, ''), text.replaceAll('\\', '/'));
  const text = shorten(stripVTControlCharacters(message));
  const [, module, importer] = /failed to resolve import "([^"]+)" from "([^"]+)"/.exec(text) ?? [];
  if (module !== undefined) {
    return `${importer}: ${module} cannot be found. This code can import playcanvas and files of the package.`;
  }
  const [line = ''] = text.trim().split('\n');
  const place = loc ? `${shorten(loc.file ?? '')}:${loc.line}: ` : '';
  return place + line.replace(/^\[\w+\]:? /, '');
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Lets the code use the same PlayCanvas as the editor: objects of another copy do not mix. */
function editorModules(): { name: string } & Record<string, unknown> {
  const engine = '\0easel:playcanvas';
  return {
    name: 'easel-editor-modules',
    enforce: 'pre',
    resolveId: (id: string) => (id === 'playcanvas' ? engine : null),
    load: (id: string) =>
      id === engine ? `module.exports = globalThis.${EDITOR_MODULES.global}.playcanvas;` : null,
  };
}

/** The types of the API for a code editor, next to the code that uses them. */
const TYPES_FILE = 'easel.d.ts';

/**
 * Writes a first module that extends the editor to a package, unless it has one already, and the
 * types of the API as this version of Easel has them.
 * @returns Whether the module was written.
 */
export function addEditorCode(folder: string): boolean {
  const isNew = editorEntry(folder) === null;
  const inside = join(folder, EDITOR_FOLDER);
  mkdirSync(inside, { recursive: true });
  writeFileSync(join(inside, TYPES_FILE), TYPES_NOTE + editorTypes);
  if (isNew) writeFileSync(join(inside, 'index.js'), starterCode, { flag: 'wx' });
  return isNew;
}

const TYPES_NOTE =
  '// Written by Easel, for code editors. “Update Types” in the Package Manager writes it again.\n\n';
