import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type * as Vite from 'vite';
import { gameScripts } from '../projects/template/vite.config.js';
import { linkedPackages, packageMount } from '../projects/template/easel-packages.mjs';
import {
  fallbackVuePlugin,
  findFallbacks,
  loadVite,
  RAPIER,
  UI_ENTRY,
} from '../projects/vite-setup';
import loadAssetsSource from '../projects/template/src/easel/load-assets.js?raw';
import lightingSource from '../projects/template/src/easel/lighting.js?raw';
import loadSceneSource from '../projects/template/src/easel/load-scene.js?raw';
import particlesSource from '../projects/template/src/easel/particles.js?raw';
import spritesSource from '../projects/template/src/easel/sprites.js?raw';
import worldUiSource from '../projects/template/src/easel/world-ui.js?raw';
import physicsSource from '../projects/template/src/easel/physics.js?raw';
import physicsSettingsSource from '../projects/template/src/easel/physics-settings.js?raw';
import physicsShapesSource from '../projects/template/src/easel/physics-shapes.js?raw';
import settingsSource from '../projects/template/src/easel/game-settings.js?raw';
import startupSource from '../projects/template/src/easel/startup.js?raw';
import consoleSource from './runtime/console.js?raw';
import pageSource from './runtime/play.html?raw';
import playSource from './runtime/play.js?raw';

const PAGE_PATH = '/__easel/play/';
const MODULE_PREFIX = 'virtual:easel/';
const GAME_PREFIX = 'game/';
const PUBLIC_FOLDER = 'public/';

export interface Game {
  /** Name of the project. */
  project: string;
  /** Contents of the scene to play, which may not be saved yet. */
  scene: string;
  /** Files with scripts in them, relative to the project. */
  scripts: readonly string[];
}

export interface ServedGame {
  url: string;
  /** Persistent Electron session for this player, independent of the scene and URL. */
  partition: string;
  /** Call this when nobody plays the game anymore. */
  remove: () => void;
}

/**
 * Serves a project to play windows, with a Vite development server like the one of `npm run dev`:
 * scripts can be TypeScript, import packages, and use what the project's Vite config sets up.
 * Instead of the project's own page, it serves one that plays a scene from the editor.
 *
 * The server starts with the first game.
 */
export class PlayServer {
  private readonly projectId: string;
  private readonly games = new Map<string, Game & { player: number }>();
  private server: Promise<Vite.ViteDevServer> | null = null;

  /**
   * @param project Folder of the project.
   * @param cacheFolder Parent of the per-project Vite caches, separate from the project's own.
   * @param isPublic Whether other devices on the network can play. The game that was added last is
   *   then also at `/`, an address that stays the same.
   */
  constructor(
    private readonly project: string,
    private readonly cacheFolder: string,
    private readonly isPublic = false,
  ) {
    const path = resolve(project);
    const key = process.platform === 'win32' ? path.toLowerCase() : path;
    this.projectId = createHash('sha256').update(key).digest('hex').slice(0, 16);
  }

  async add(game: Game): Promise<ServedGame> {
    this.server ??= this.start(game.scripts);
    let server: Vite.ViteDevServer;
    try {
      server = await this.server;
    } catch (error) {
      this.server = null; // so the next game tries again
      throw error;
    }
    const origin = server.resolvedUrls?.local[0];
    if (!origin) throw new Error('The server of the game has no address');
    const id = randomUUID();
    // Reuse the lowest free number without changing any player that is still running.
    const busy = new Set([...this.games.values()].map((game) => game.player));
    let player = 1;
    while (busy.has(player)) player++;
    this.games.set(id, { ...game, player });
    return {
      url: new URL(PAGE_PATH + id, origin).href,
      partition: `persist:play-${this.projectId}-${player}`,
      remove: () => this.games.delete(id),
    };
  }

  async close(): Promise<void> {
    const server = await this.server?.catch(() => null);
    this.server = null;
    this.games.clear();
    await server?.close();
  }

  private async start(scripts: readonly string[]): Promise<Vite.ViteDevServer> {
    // Vite does not serve files from paths with links or short Windows names (`RUNNER~1`) in them.
    const root = await realpath(this.project);
    // Two servers cannot share a cache: each replaces the packages the other one prepared.
    const cache = join(this.cacheFolder, this.projectId + (this.isPublic ? '-phone' : ''));
    await mkdir(cache, { recursive: true });
    const cacheDir = await realpath(cache);

    const vite = await loadVite(root);
    const { engine, rapier, vue, alias } = findFallbacks(root, 'play');
    const sources = scripts.filter((path) => !path.startsWith(PUBLIC_FOLDER));
    const hasUi = existsSync(join(root, UI_ENTRY));
    if (hasUi) sources.push(UI_ENTRY);
    const number = parseInt(this.projectId.slice(0, 8), 16);
    const server = await vite.createServer({
      root,
      base: '/',
      publicDir: 'public',
      cacheDir,
      clearScreen: false,
      logLevel: 'warn',
      plugins: [
        this.createPlugin(),
        linkedPackages(() => import('virtual:easel-prefab-sync')),
        gameScripts(),
        hasUi && fallbackVuePlugin(),
      ],
      resolve: { alias },
      optimizeDeps: {
        // Prepare the packages that scripts use before the first game asks for them.
        ...(sources.length > 0 ? { entries: sources } : {}),
        include: [...(engine ? [] : ['playcanvas']), ...(rapier ? [] : [RAPIER])],
        exclude: [
          ...(engine ? ['playcanvas'] : []),
          ...(rapier ? [RAPIER] : []),
          ...(vue ? ['vue'] : []),
        ],
      },
      server: {
        host: this.isPublic ? '0.0.0.0' : '127.0.0.1',
        // A different port would silently give every player fresh localStorage and IndexedDB.
        // Spread projects across loopback ports so they rarely contend for the same one.
        port: this.isPublic ? 10000 + (number % 10000) : 20000 + (number % 20000),
        // A phone is told the port each time, so there another one is better than none.
        strictPort: !this.isPublic,
        open: false,
        fs: {
          allow: [
            vite.searchForWorkspaceRoot(root),
            cacheDir,
            ...(engine ? [engine] : []),
            ...(rapier ? [rapier] : []),
            ...(vue ? [vue] : []),
          ],
        },
      },
    });
    try {
      return await server.listen();
    } catch (error) {
      await server.close();
      throw error;
    }
  }

  private createPlugin(): Vite.Plugin {
    return {
      name: 'easel-play',
      enforce: 'pre',
      resolveId: (id, importer) => {
        if (id.startsWith(MODULE_PREFIX)) return id;
        if (importer?.startsWith(MODULE_PREFIX)) {
          if (id === '../../projects/template/src/easel/startup.js')
            return MODULE_PREFIX + 'startup';
          if (id === './lighting.js') return MODULE_PREFIX + 'lighting';
          if (id === './particles.js') return MODULE_PREFIX + 'particles';
          if (id === './sprites.js') return MODULE_PREFIX + 'sprites';
          if (id === './world-ui.js') return MODULE_PREFIX + 'world-ui';
          if (id === './physics.js') return MODULE_PREFIX + 'physics';
          if (id === './physics-settings.js') return MODULE_PREFIX + 'physics-settings';
          if (id === './physics-shapes.js') return MODULE_PREFIX + 'physics-shapes';
          if (id === './game-settings.js') return MODULE_PREFIX + 'game-settings';
          if (id === './load-assets.js') return MODULE_PREFIX + 'load-assets';
          if (id === './load-scene.js') return MODULE_PREFIX + 'load-scene';
        }
        return null;
      },
      load: (id) => this.load(id),
      configureServer: (server) => {
        server.middlewares.use((req, res, next) => {
          const path = req.url?.split('?')[0] ?? '';
          const isLatest = this.isPublic && path === '/';
          if (!isLatest && !path.startsWith(PAGE_PATH)) return next();
          const id = isLatest
            ? ([...this.games.keys()].at(-1) ?? '')
            : path.slice(PAGE_PATH.length);
          const isKnown = this.games.has(id);
          res.statusCode = isKnown ? 200 : 404;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(isKnown ? pageSource.replace('{{id}}', id) : 'This game was closed.');
        });
      },
    };
  }

  /** Source of the modules that are not files of the project. */
  private load(id: string): string | null {
    if (!id.startsWith(MODULE_PREFIX)) return null;
    const name = id.slice(MODULE_PREFIX.length);
    if (name === 'startup') return startupSource;
    if (name === 'game-settings') return settingsSource;
    if (name === 'play') return playSource;
    if (name === 'console') return consoleSource;
    if (name === 'lighting') return lightingSource;
    if (name === 'particles') return particlesSource;
    if (name === 'sprites') return spritesSource;
    if (name === 'world-ui') return worldUiSource;
    if (name === 'physics') return physicsSource;
    if (name === 'physics-settings') return physicsSettingsSource;
    if (name === 'physics-shapes') return physicsShapesSource;
    if (name === 'load-scene') return loadSceneSource;
    if (name === 'load-assets') return loadAssetsSource;
    if (name === 'playcanvas') return `export * from 'playcanvas';`;
    const game = name.startsWith(GAME_PREFIX) && this.games.get(name.slice(GAME_PREFIX.length));
    return game ? gameModule(game, existsSync(join(this.project, UI_ENTRY))) : null;
  }
}

/** The module that starts a game. */
function gameModule({ project, scene, scripts }: Game, hasUi: boolean): string {
  const entries = scripts
    .filter((path) => !path.startsWith(PUBLIC_FOLDER + packageMount + '/'))
    .map((path) => {
      const load = path.startsWith(PUBLIC_FOLDER)
        ? `loadPublicScript(${JSON.stringify(publicUrl(path))})`
        : `import(${JSON.stringify(`/${path}`)})`;
      return `{ path: ${JSON.stringify(path)}, load: () => ${load} }`;
    });
  // The console comes first, to show what the engine and the scripts print while they load.
  return `import { installConsole } from '${MODULE_PREFIX}console';
import { packageScripts, packageImports } from 'virtual:easel-packages';
import { addScene } from '${MODULE_PREFIX}load-scene';
import { play } from '${MODULE_PREFIX}play';
import { loadPublicScript } from '${MODULE_PREFIX}startup';
play({
  console: installConsole(),
  addScene,
  project: ${JSON.stringify(project)},
  scene: JSON.parse(${JSON.stringify(scene)}),
  ${hasUi ? `loadUi: () => import('/${UI_ENTRY}'),` : ''}
  packageImports,
  scripts: [...packageScripts, ${entries.join(', ')}],
});
`;
}

function publicUrl(path: string): string {
  const parts = path.slice(PUBLIC_FOLDER.length).split('/');
  return `/${parts.map(encodeURIComponent).join('/')}`;
}
