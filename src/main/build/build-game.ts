// Makes a finished web build of a project with its Vite setup. Needs nothing of Electron: the
// editor runs it in a process of its own, see `run-build.ts`.
import { existsSync } from 'node:fs';
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  rmdir,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import type * as Vite from 'vite';
import { BUILD_MARKER, START_SCENE_VARIABLE, type BuildResult } from '../../shared/build';
import type {
  BuildDestinations,
  BuildOptions,
  StoredBuild,
  UnusedAssets,
} from '../../shared/build';
import { SCENE_FILE_EXTENSION } from '../../shared/ipc';
import { withoutLooks } from '../../shared/object-looks';
import { isPackageAsset, PREFAB_FILE_EXTENSION, PUBLIC_FOLDER } from '../../shared/project';
import { isRecord } from '../../shared/records';
import { checkPackageApis } from '../projects/package-problems';
import { fallbackVuePlugin, findFallbacks, loadVite, UI_ENTRY } from '../projects/vite-setup';
import { findBuild, storeBuild } from './build-history';
import type { ServerBuild, ServerProgram } from './build-server';
import { KEEP_NAMES, minifyFiles } from './minify';
import { findUsedAssets } from './used-files';
import { writeZip } from './zip';

/** The options of a build, for a project. */
export interface BuildJob extends BuildOptions {
  /** Folder of the project. */
  root: string;
  /** The programs of the multiplayer server, which a build with a server needs. */
  serverBuild?: ServerBuild;
  /** The `favicon.ico` made of the app icon, if the game has one. */
  favicon?: Uint8Array | undefined;
}

/** What the server reads of the game: scenes, prefabs and the meshes of colliders. */
const SERVER_ASSET = /\.(?:scene\.json|prefab\.json|mesh\.glb)$/;
/** The entry module of projects made by Easel, relative to the project. */
const ENTRY = /^src\/main\.[cm]?[jt]sx?$/;
/** A link of a page to an icon of its own, with the line it is on. */
const ICON_LINK =
  /[ \t]*<link\b[^>]*\brel\s*=\s*(["']?)(?:shortcut )?icon\1(?=[\s/>])[^>]*>\r?\n?/gi;
/** A scene that the entry module loads by its name, as older projects do. */
const LOADED_SCENE = /(\bloadScene\(\s*[\w$.]+\s*,\s*)(['"`])[^'"`\r\n$]*\.scene\.json\2/g;

/** The scenes a build can include: those in `public`, relative to the project. */
export async function listScenes(root: string): Promise<string[]> {
  const files = await listFiles(join(root, PUBLIC_FOLDER));
  return files
    .filter((path) => path.endsWith(`.${SCENE_FILE_EXTENSION}`))
    .filter((path) => !path.split('/').some((n) => n.startsWith('.') || n === 'node_modules'))
    .map((path) => PUBLIC_FOLDER + path);
}

/** What {@link checkBuild} found out about a build. Paths are absolute. */
interface CheckedBuild {
  root: string;
  destination: string;
  /** All scenes of the project, relative to it. */
  all: string[];
  server: { destination: string; config: Record<string, unknown> } | null;
}

/** Throws a message for the user if a build cannot work, before anything is built. */
export async function checkBuild(job: BuildJob): Promise<CheckedBuild> {
  const root = await realpath(job.root);
  const destination = resolve(root, job.destination);
  const all = await listScenes(root);
  const missing = job.scenes.find((scene) => !all.includes(scene));
  if (missing !== undefined) throw new Error(`${missing} does not exist anymore.`);
  if (all.length > 0 && job.startScene === null) throw new Error('Choose a start scene.');
  if (job.startScene !== null && !job.scenes.includes(job.startScene)) {
    throw new Error('The start scene has to be one of the scenes in the build.');
  }
  if (!job.overwrite && (await findBuild(root, job.version))) {
    throw new Error(`Version ${job.version} is built already. Choose another one.`);
  }
  await checkDestination(root, destination, job.format);
  checkPackageApis(root);
  if (!job.server) return { root, destination, all, server: null };

  const folder = resolve(root, job.server.destination);
  await checkDestination(root, folder, 'server');
  // Each build replaces what is in its folder. A server among the files of the game would also be
  // offered to everyone by the web server.
  if (isInside(destination, folder) || isInside(folder, destination)) {
    throw new Error('Build the game and the server into separate folders, not one in the other.');
  }
  const config = await readServerConfig(root);
  const { scene = 'scenes/Main.scene.json' } = config;
  if (!job.scenes.includes(PUBLIC_FOLDER + posix.normalize(String(scene)))) {
    throw new Error(
      `The server runs ${String(scene)}, which is not in the build. Include that scene, or ` +
        'change "scene" in server/server.json.',
    );
  }
  return { root, destination, all, server: { destination: folder, config } };
}

async function readServerConfig(root: string): Promise<Record<string, unknown>> {
  let config: unknown;
  try {
    config = JSON.parse(await readFile(join(root, 'server/server.json'), 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read server/server.json: ${(error as Error).message}`, {
      cause: error,
    });
  }
  if (!isRecord(config)) throw new Error('server/server.json has to hold an object.');
  return config;
}

/**
 * Builds a game, without the assets that it does not use, and puts a folder together that its
 * multiplayer server runs in. The project keeps a copy of both. What is at the destinations already,
 * and a build with the same version, is only replaced once the build succeeded.
 * Set `NODE_ENV` to `production`, or Vite makes a development build.
 */
export async function buildGame(job: BuildJob): Promise<BuildResult> {
  const { root, destination, all, server: serverFolder } = await checkBuild(job);
  const { serverBuild } = job;
  if (serverFolder && !serverBuild) throw new Error('The server was not compiled.');

  const temporary = await mkdtemp(join(tmpdir(), 'easel-build-'));
  try {
    const output = join(temporary, 'game');
    const startScene = job.startScene?.slice(PUBLIC_FOLDER.length) ?? null;
    const code = await bundle(root, output, startScene, job.minify);
    const left = all.filter((scene) => !job.scenes.includes(scene));
    for (const scene of left) {
      await rm(join(output, scene.slice(PUBLIC_FOLDER.length)), { force: true });
    }
    const unused = await removeUnused(root, output, job.scenes, code);
    if (job.favicon) await placeFavicon(output, job.favicon);
    const files = await listFiles(output);
    await removeLooks(output, files);
    if (job.minify) {
      // The code that Vite put together is small already.
      const copied = files.filter((path) => !code.files.has(path));
      await minifyFiles(output, copied);
    }
    const { version } = job;
    const staging = join(temporary, 'server');
    let server: BuildResult['server'] = null;
    if (serverFolder && serverBuild) {
      const { programs, systems, missing } = serverBuild;
      const bytes = await stageServer(serverFolder.config, programs, output, files, staging);
      server = { path: serverFolder.destination, bytes, systems, missing };
    }

    let bytes = await sizeOf(output, files);
    const scenes = job.scenes.map((scene) => scene.slice(PUBLIC_FOLDER.length));
    const stored: StoredBuild = {
      version,
      date: Date.now(),
      minified: job.minify,
      scenes,
      startScene,
      game: { files: files.length, bytes },
      server: server && { bytes: server.bytes, systems: server.systems },
    };
    await storeBuild(root, stored, { game: output, server: server && staging }, async () => {
      // First, as it can fail: the program cannot be replaced while it runs.
      if (server && serverBuild) {
        await placeServer(server.path, staging, serverBuild.programs, version);
      }
      if (job.format === 'zip') {
        await mkdir(dirname(destination), { recursive: true });
        const entries = files.map((name) => ({ name, file: join(output, name) }));
        bytes = await writeZip(destination, entries);
        return;
      }
      const marker = {
        format: 'easel-build',
        version: 1,
        gameVersion: version,
        startScene,
        scenes,
      };
      await replaceContents(destination, output, JSON.stringify(marker, null, 2) + '\n');
    });
    return { stored, path: destination, files: files.length, bytes, unused, server };
  } finally {
    await rm(temporary, { recursive: true, force: true, maxRetries: 5 });
  }
}

/** Takes out of scenes and prefabs what is only for the editor, such as icons of objects. */
async function removeLooks(output: string, files: readonly string[]): Promise<void> {
  const extensions = [`.${SCENE_FILE_EXTENSION}`, `.${PREFAB_FILE_EXTENSION}`];
  for (const path of files) {
    if (!extensions.some((extension) => path.endsWith(extension))) continue;
    const file = join(output, path);
    const text = await readFile(file, 'utf8');
    const kept = withoutLooks(text);
    if (kept !== text) await writeFile(file, kept, 'utf8');
  }
}

/** Puts the app icon at the top of the build, and makes it the only icon that the page names. */
async function placeFavicon(output: string, favicon: Uint8Array): Promise<void> {
  await writeFile(join(output, 'favicon.ico'), favicon);
  const page = join(output, 'index.html');
  if (!existsSync(page)) return;
  const html = (await readFile(page, 'utf8')).replace(ICON_LINK, '');
  // A page without a head still takes the link, in front of everything else.
  const end = /<\/head>/i.exec(html)?.index ?? 0;
  const link = '<link rel="icon" href="./favicon.ico" />\n';
  await writeFile(page, html.slice(0, end) + link + html.slice(end), 'utf8');
}

/**
 * Puts a server together: its programs, its settings, and what it reads of the built game.
 * @param game The folder with the built game.
 * @param files The files in there.
 * @param staging The folder to make, which does not exist yet.
 * @returns The size of it.
 */
async function stageServer(
  config: Record<string, unknown>,
  programs: readonly ServerProgram[],
  game: string,
  files: readonly string[],
  staging: string,
): Promise<number> {
  await mkdir(staging);
  for (const { path, name } of programs) await cp(path, join(staging, name));
  const settings = { ...config, public: 'public' };
  await writeFile(join(staging, 'server.json'), JSON.stringify(settings, null, 2) + '\n', 'utf8');
  for (const file of files.filter((path) => SERVER_ASSET.test(path))) {
    await cp(join(game, file), join(staging, 'public', file));
  }
  return sizeOf(staging, await listFiles(staging));
}

/** Fills the folder of the server with what {@link stageServer} made. */
async function placeServer(
  destination: string,
  staging: string,
  programs: readonly ServerProgram[],
  gameVersion: string,
): Promise<void> {
  const names = programs.map(({ name }) => name);
  const marker = { format: 'easel-server-build', version: 1, gameVersion, programs: names };
  try {
    await replaceContents(destination, staging, JSON.stringify(marker, null, 2) + '\n');
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'ETXTBSY') throw error;
    throw new Error(
      `Cannot replace the server in ${destination}. If it is running, stop it and build again.`,
      { cause: error },
    );
  }
}

async function sizeOf(folder: string, files: readonly string[]): Promise<number> {
  let bytes = 0;
  for (const file of files) bytes += (await stat(join(folder, file))).size;
  return bytes;
}

/** Deletes the files of `public` and linked packages from a build that the game does not load. */
async function removeUnused(
  root: string,
  output: string,
  scenes: readonly string[],
  code: BundledCode,
): Promise<UnusedAssets> {
  const copied = new Set(await listFiles(join(root, PUBLIC_FOLDER)));
  const files = await listFiles(output);
  const isAsset = (path: string): boolean =>
    path !== 'index.html' && (copied.has(path) || isPackageAsset(path));
  const assets = files.filter(isAsset);
  const used = await findUsedAssets({
    folder: output,
    assets,
    scenes: scenes.map((scene) => scene.slice(PUBLIC_FOLDER.length)),
    others: files.filter((path) => !isAsset(path) && !code.files.has(path)),
    code: code.modules,
    server: join(root, 'server'),
  });
  const unused: UnusedAssets = { files: assets.filter((path) => !used.has(path)), bytes: 0 };
  for (const path of unused.files) {
    unused.bytes += (await stat(join(output, path))).size;
    await rm(join(output, path));
  }
  await removeEmptyFolders(output);
  return unused;
}

async function removeEmptyFolders(folder: string): Promise<void> {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = join(folder, entry.name);
    await removeEmptyFolders(path);
    if ((await readdir(path)).length === 0) await rmdir(path);
  }
}

/** The code that Vite put into a build. */
interface BundledCode {
  /** What was in the modules of the game, without those of installed packages. */
  modules: string[];
  /** The files that all of the modules are in now, relative to the build. */
  files: Set<string>;
}

/** Runs `vite build` with the project's config, into a folder. */
async function bundle(
  root: string,
  output: string,
  startScene: string | null,
  minify: boolean,
): Promise<BundledCode> {
  const vite = await loadVite(root);
  const { alias, engine } = findFallbacks(root, 'build');
  const start = startScenePlugin(root, startScene);
  const code: BundledCode = { modules: [], files: new Set() };
  await vite.build({
    root,
    mode: 'production',
    publicDir: 'public',
    logLevel: 'error',
    clearScreen: false,
    plugins: [
      start.plugin,
      engine !== null && packageRulesPlugin(),
      existsSync(join(root, UI_ENTRY)) && fallbackVuePlugin(),
      codePlugin(code),
      minifyPlugin(minify, 'rolldownVersion' in vite),
    ],
    resolve: { alias },
    build: { outDir: output, emptyOutDir: true, copyPublicDir: true, watch: null, write: true },
  });
  if (startScene !== null && !start.isUsed()) {
    throw new Error(
      `The game does not take the start scene. In src/main.js, load ` +
        `import.meta.env.${START_SCENE_VARIABLE} instead of a fixed scene, for example:\n` +
        `loadScene(app, import.meta.env.${START_SCENE_VARIABLE} || 'scenes/Main.scene.json')`,
    );
  }
  return code;
}

/**
 * Lends the project the rules by which it reads its packages. Its own copy of them imports PlayCanvas,
 * which is not installed. `easel-packages.mjs` looks for this.
 */
function packageRulesPlugin(): Vite.Plugin {
  return {
    name: 'easel-build-package-rules',
    api: { packageRules: () => import('virtual:easel-prefab-sync') },
  };
}

/** Notes the code of a build, after other plugins made JavaScript of TypeScript and Vue files. */
function codePlugin(code: BundledCode): Vite.Plugin {
  return {
    name: 'easel-build-code',
    enforce: 'post',
    transform(text, id) {
      // The styles are read from the build. Installed packages do not know the files of the game.
      const isStyle = /\.(?:css|s[ac]ss|less|styl(?:us)?|p(?:ost)?css)(?:$|\?)/.test(id);
      if (isStyle || id.startsWith('\0') || id.split(/[\\/]/).includes('node_modules')) return;
      code.modules.push(text);
    },
    writeBundle(_, bundle) {
      for (const [name, { type }] of Object.entries(bundle)) {
        if (type === 'chunk') code.files.add(name);
      }
    },
  };
}

/**
 * Has Vite minify the code or keep it readable, whatever the project's config says.
 * @param hasRolldown False for a project with a Vite from before version 8, which uses esbuild.
 */
function minifyPlugin(minify: boolean, hasRolldown: boolean): Vite.Plugin {
  const name = 'easel-build-minify';
  if (!minify) {
    return { name, config: () => ({ build: { minify: false, cssMinify: false } }) };
  }
  return {
    name,
    config: ({ build, esbuild }) => ({
      build: {
        // A project can have chosen another minifier.
        minify: build?.minify || true,
        ...(build?.cssMinify === false ? { cssMinify: true } : {}),
        ...(build?.minify === 'terser'
          ? {
              terserOptions: {
                keep_classnames: true,
                format: { comments: false },
              } as Vite.TerserOptions,
            }
          : {}),
      },
      ...(hasRolldown || esbuild === false
        ? {}
        : {
            esbuild: { legalComments: 'none', keepNames: true } as Vite.UserConfig['esbuild'] & {},
          }),
    }),
    outputOptions(options) {
      if (!hasRolldown || (options.minify !== true && typeof options.minify !== 'object')) return;
      const chosen = options.minify === true ? {} : options.minify;
      return { ...options, comments: false, minify: { ...KEEP_NAMES, ...chosen } };
    },
  };
}

/**
 * Gives the game its start scene, and addresses that work in any folder of a web server unless the
 * project's config names one.
 */
function startScenePlugin(
  root: string,
  startScene: string | null,
): { plugin: Vite.Plugin; isUsed: () => boolean } {
  const variable = `import.meta.env.${START_SCENE_VARIABLE}`;
  let used = false;
  const plugin: Vite.Plugin = {
    name: 'easel-build',
    enforce: 'pre',
    config: (config) => ({
      ...(!config.base || config.base === '/' ? { base: './' } : {}),
      ...(startScene === null ? {} : { define: { [variable]: JSON.stringify(startScene) } }),
    }),
    transform(code, id) {
      const path = relative(root, id.split('?')[0]!).split(sep).join('/');
      if (path.startsWith('..') || path.split('/').includes('node_modules')) return;
      if (code.includes(variable)) {
        used = true;
        return;
      }
      if (startScene === null || !ENTRY.test(path)) return;
      // With several, it is unclear which one the game starts with.
      if ([...code.matchAll(LOADED_SCENE)].length !== 1) return;
      used = true;
      const scene = JSON.stringify(startScene);
      return { code: code.replace(LOADED_SCENE, (_, call: string) => call + scene), map: null };
    },
  };
  return { plugin, isUsed: () => used };
}

/**
 * Keeps a build from deleting anything but an earlier build, and from ending up among the files of
 * the game, which the next build would include.
 */
async function checkDestination(
  root: string,
  destination: string,
  kind: keyof BuildDestinations,
): Promise<void> {
  if (isInside(join(root, PUBLIC_FOLDER), destination)) {
    throw new Error('Build outside of public/, or the next build would include this one.');
  }
  const info = await stat(destination).catch(() => null);
  if (kind === 'zip') {
    if (!destination.toLowerCase().endsWith('.zip')) {
      throw new Error('The name of a zip file has to end with .zip.');
    }
    if (info?.isDirectory()) throw new Error(`${destination} is a folder.`);
    return;
  }
  if (isInside(destination, root)) {
    throw new Error('Choose a folder that does not have the project in it.');
  }
  const sources = ['src', '.easel', 'node_modules', ...(kind === 'server' ? ['server'] : [])];
  if (sources.some((name) => isInside(join(root, name), destination))) {
    throw new Error(`Do not build into the ${sources.join(', ')} folders of the project.`);
  }
  if (!info) return;
  if (!info.isDirectory()) throw new Error(`${destination} is a file, not a folder.`);
  const entries = await readdir(destination);
  // Vite itself empties `dist`, so it is nobody's place to keep files.
  const isDist = kind === 'folder' && relative(join(root, 'dist'), destination) === '';
  if (entries.length > 0 && !entries.includes(BUILD_MARKER) && !isDist) {
    throw new Error(
      `${destination} already has files in it that are not a build. Choose a new or empty folder.`,
    );
  }
}

/** Fills a folder with a build. Hidden entries, such as `.git`, stay. */
async function replaceContents(folder: string, source: string, marker: string): Promise<void> {
  await mkdir(folder, { recursive: true });
  // First, so the folder can be built into again even if what follows fails.
  await writeFile(join(folder, BUILD_MARKER), marker, 'utf8');
  for (const name of await readdir(folder)) {
    if (name.startsWith('.') || name === BUILD_MARKER) continue;
    await rm(join(folder, name), { recursive: true, force: true, maxRetries: 5 });
  }
  await cp(source, folder, { recursive: true });
}

function isInside(folder: string, path: string): boolean {
  const rest = relative(folder, path);
  return rest !== '..' && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

/** All files below a folder, relative to it with forward slashes. Empty if there is no folder. */
async function listFiles(folder: string): Promise<string[]> {
  if (!existsSync(folder)) return [];
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
}
