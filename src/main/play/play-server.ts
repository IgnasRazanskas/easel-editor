import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type * as Vite from 'vite';
import { NOTHING_IN_PLAY, type PackagesInPlay } from '../../shared/package-play';
import { readLiveMessage, type LiveMessage, type LiveRequest } from '../../shared/live-game';
import type { LivePictureRequest } from '../../shared/live-picture';
import { isCodePlace, type CodePosition, type GameMessage } from '../../shared/problems';
import { asRecord } from '../../shared/records';
import { gameScripts } from '../projects/template/vite.config.js';
import { linkedPackages, packageMount } from '../projects/template/easel-packages.mjs';
import {
  fallbackVuePlugin,
  findFallbacks,
  loadVite,
  RAPIER,
  UI_ENTRY,
} from '../projects/vite-setup';
import { locateMessages, readMessages } from './game-log';
import animationSource from '../projects/template/src/easel/animation.js?raw';
import fontsSource from '../projects/template/src/easel/fonts.js?raw';
import loadAssetsSource from '../projects/template/src/easel/load-assets.js?raw';
import loadingSource from '../projects/template/src/easel/loading.js?raw';
import lightingSource from '../projects/template/src/easel/lighting.js?raw';
import loadSceneSource from '../projects/template/src/easel/load-scene.js?raw';
import particlesSource from '../projects/template/src/easel/particles.js?raw';
import spritesSource from '../projects/template/src/easel/sprites.js?raw';
import staticObjectsSource from '../projects/template/src/easel/static-objects.js?raw';
import uiBatchesSource from '../projects/template/src/easel/ui-batches.js?raw';
import uiShapesSource from '../projects/template/src/easel/ui-shapes.js?raw';
import worldUiSource from '../projects/template/src/easel/world-ui.js?raw';
import postProcessingSource from '../projects/template/src/easel/post-processing.js?raw';
import postProcessingSettingsSource from '../projects/template/src/easel/post-processing-settings.js?raw';
import packageRuntimeSource from '../projects/template/src/easel/package-runtime.js?raw';
import physicsSource from '../projects/template/src/easel/physics.js?raw';
import physicsSettingsSource from '../projects/template/src/easel/physics-settings.js?raw';
import physicsShapesSource from '../projects/template/src/easel/physics-shapes.js?raw';
import settingsSource from '../projects/template/src/easel/game-settings.js?raw';
import startupSource from '../projects/template/src/easel/startup.js?raw';
import { EASEL_LOADER } from '../../shared/easel-loader';
import loaderStyle from '../../shared/easel-loader.css?raw';
import consoleSource from './runtime/console.js?raw';
import editorLinkSource from './runtime/editor-link.js?raw';
import inEditorSource from './runtime/in-editor.html?raw';
import liveSource from './runtime/live.js?raw';
import liveViewSource from './runtime/live-view.js?raw';
import liveComponentsSource from './runtime/live-components.js?raw';
import livePhysicsSource from './runtime/live-physics.js?raw';
import pauseSource from './runtime/pause.js?raw';
import pageSource from './runtime/play.html?raw';
import playSource from './runtime/play.js?raw';
import readObjectsSource from './runtime/read-objects.js?raw';
import sceneViewSource from './runtime/scene-view.js?raw';
import stackSource from './runtime/stack.js?raw';
import staticWatchSource from './runtime/static-watch.js?raw';

const PAGE_PATH = '/__easel/play/';
/** After the address of a page: what the game that runs in it should show now. */
const STATE_PATH = '/state';
/** After the address of a page: what packages show in the games. */
const PACKAGES_PATH = '/packages';
/** After the address of the page around the game of Play in Editor: the page of the game itself. */
const GAME_PATH = '/game';
const MODULE_PREFIX = 'virtual:easel/';
const GAME_PREFIX = 'game/';
const PUBLIC_FOLDER = 'public/';

/** The modules that are not files of the project, by what follows {@link MODULE_PREFIX}. */
const MODULES: Record<string, string> = {
  startup: startupSource,
  'game-settings': settingsSource,
  play: playSource,
  console: consoleSource,
  stack: stackSource,
  'editor-link': editorLinkSource,
  live: liveSource,
  'live-components': liveComponentsSource,
  'live-physics': livePhysicsSource,
  'live-view': liveViewSource,
  'read-objects': readObjectsSource,
  'scene-view': sceneViewSource,
  pause: pauseSource,
  'static-watch': staticWatchSource,
  animation: animationSource,
  fonts: fontsSource,
  lighting: lightingSource,
  particles: particlesSource,
  sprites: spritesSource,
  'static-objects': staticObjectsSource,
  'ui-batches': uiBatchesSource,
  'ui-shapes': uiShapesSource,
  'world-ui': worldUiSource,
  'post-processing': postProcessingSource,
  'post-processing-settings': postProcessingSettingsSource,
  'package-runtime': packageRuntimeSource,
  physics: physicsSource,
  'physics-settings': physicsSettingsSource,
  'physics-shapes': physicsShapesSource,
  'load-scene': loadSceneSource,
  'load-assets': loadAssetsSource,
  loading: loadingSource,
  playcanvas: `export * from 'playcanvas';`,
};
/** How they import each other, next to them or from the files of new projects. */
const MODULE_IMPORT = /^(?:\.|\.\.\/\.\.\/projects\/template\/src\/easel)\/([\w-]+)\.js$/;

export interface Game {
  /** Name of the project. */
  project: string;
  /** Contents of the scene to play, which may not be saved yet. */
  scene: string;
  /** Its file below `public/`, for packages. Left out or null if it has none. */
  path?: string | null;
  /** Files with scripts in them, relative to the project. */
  scripts: readonly string[];
  /** Whether it is the game of Play in Editor, which does not follow what is edited. */
  inEditor?: boolean;
  /** Called when that game has started, and with its answers to {@link ServedGame.ask}. */
  onLive?: (message: LiveMessage) => void;
  /** Called when that game loads, and when it locks the mouse or lets go of it. */
  onMouseLock?: (isLocked: boolean) => void;
}

interface RunningGame extends Game {
  player: number;
  /** Whether it waits, like the first player while its scene is edited. */
  paused: boolean;
  isMouseLocked: boolean;
  /** The page that said last that the game has started. */
  page?: Vite.WebSocketClient;
}

export interface ServedGame {
  url: string;
  /** Persistent Electron session for this player, independent of the scene and URL. */
  partition: string;
  /** Changes the running game. Reloading its page also starts it with this from now on. */
  update: (changes: { scene?: string; paused?: boolean }) => void;
  /** Runs one frame of the game of Play in Editor if it is paused. */
  step: () => void;
  /**
   * Asks the game of Play in Editor what is in it.
   * @param session What the game called itself when it started.
   */
  ask: (session: string, request: LiveRequest) => void;
  /** Tells that game how to draw its picture in the Scene view, and asks about it. */
  look: (session: string, request: LivePictureRequest) => void;
  /** Whether the game has the mouse for itself, so keys with Ctrl or Shift are for it too. */
  isMouseLocked: () => boolean;
  /** Call this when nobody plays the game anymore. */
  remove: () => void;
}

/** What the pages of the games need from the editor. */
export interface PlayConsole {
  /** Called with what the games print, a few times a second at most. */
  onMessages: (messages: GameMessage[]) => void;
  /** Shows a line of the project in the code editor. The path can be anything. */
  openFile: (position: CodePosition) => Promise<void>;
  /** The user does not want to wait for packages. */
  onSkip: () => void;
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
  private readonly games = new Map<string, RunningGame>();
  private server: Promise<Vite.ViteDevServer> | null = null;
  private packages = NOTHING_IN_PLAY;

  /**
   * @param project Folder of the project.
   * @param cacheFolder Parent of the per-project Vite caches, separate from the project's own.
   * @param isPublic Whether other devices on the network can play. The game that was added last is
   *   then also at `/`, an address that stays the same.
   * @param editor Without it, the consoles of the games do not know the files of the project.
   * @param readUnsaved Gives what games get instead of a file below `public`, which the user changed
   *   in the editor and did not save.
   */
  constructor(
    private readonly project: string,
    private readonly cacheFolder: string,
    private readonly isPublic = false,
    private readonly editor?: PlayConsole,
    private readonly readUnsaved: (path: string) => string | undefined = () => undefined,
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
    const served: RunningGame = { ...game, player, paused: false, isMouseLocked: false };
    this.games.set(id, served);
    return {
      url: new URL(PAGE_PATH + id, origin).href,
      partition: `persist:play-${this.projectId}-${player}`,
      update: ({ scene = served.scene, paused = served.paused }) => {
        if (!this.games.has(id)) return;
        if (served.scene === scene && served.paused === paused) return;
        Object.assign(served, { scene, paused });
        // Otherwise reloading the page would start the game with the scene from before.
        const module = server.moduleGraph.getModuleById(MODULE_PREFIX + GAME_PREFIX + id);
        if (module) server.moduleGraph.invalidateModule(module);
        server.ws.send('easel:play', { id, paused });
      },
      step: () => server.ws.send('easel:step', { id }),
      // Only to its page, as this can be a lot.
      ask: (session, request) => served.page?.send('easel:live', { ...request, id, session }),
      look: (session, request) => served.page?.send('easel:look', { ...request, id, session }),
      isMouseLocked: () => served.isMouseLocked,
      remove: () => this.games.delete(id),
    };
  }

  /**
   * Tells all games that a material or post-processing profile has changed.
   * @param path Relative to the `public` folder.
   */
  async updateAsset(path: string): Promise<void> {
    const server = await this.server?.catch(() => null);
    server?.ws.send('easel:asset', { path });
  }

  /** Call with every change of what packages show in the games. */
  showPackages(state: PackagesInPlay): void {
    this.packages = state;
    // The pages then ask for it.
    this.server?.then(
      (server) => server.ws.send('easel:packages'),
      () => undefined, // whoever added the game hears about that
    );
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
    if (this.editor) this.connectConsoles(server, root, this.editor);
    try {
      return await server.listen();
    } catch (error) {
      await server.close();
      throw error;
    }
  }

  private connectConsoles(
    server: Vite.ViteDevServer,
    root: string,
    { onMessages, openFile, onSkip }: PlayConsole,
  ): void {
    const gameOf = (data: unknown): RunningGame | undefined => {
      const { id } = asRecord(data);
      return typeof id === 'string' ? this.games.get(id) : undefined;
    };
    let previous = Promise.resolve(); // so they stay in order
    server.ws.on('easel:console', (data: unknown) => {
      const game = gameOf(data);
      if (!game) return;
      const { player } = game;
      previous = previous
        .then(async () => onMessages(await readMessages(server, root, player, data)))
        .catch(console.error);
    });
    server.ws.on('easel:live', (data: unknown, page: Vite.WebSocketClient) => {
      const game = gameOf(data);
      const message = readLiveMessage(data);
      if (!game?.onLive || !message) return;
      game.page = page;
      game.onLive(message);
    });
    server.ws.on('easel:mouse-lock', (data: unknown) => {
      const game = gameOf(data);
      if (!game) return;
      game.isMouseLocked = asRecord(data)['isLocked'] === true;
      game.onMouseLock?.(game.isMouseLocked);
    });
    server.ws.on('easel:skip', (data: unknown) => {
      if (gameOf(data)) onSkip();
    });
    server.ws.on('easel:locate', (data: unknown, client: Vite.WebSocketClient) => {
      if (!gameOf(data)) return;
      const { request, messages } = asRecord(data);
      locateMessages(server, root, messages)
        .then((located) => client.send('easel:located', { request, messages: located }))
        .catch(console.error);
    });
    server.ws.on('easel:open', (data: unknown, client: Vite.WebSocketClient) => {
      const { path } = asRecord(data);
      if (!gameOf(data) || typeof path !== 'string' || !isCodePlace(data)) return;
      openFile({ path, line: data.line, column: data.column }).catch((error: unknown) => {
        // Whoever clicked looks at the console of the game.
        const message = error instanceof Error ? error.message : String(error);
        client.send('easel:open-failed', { message });
      });
    });
  }

  private createPlugin(): Vite.Plugin {
    return {
      name: 'easel-play',
      enforce: 'pre',
      resolveId: (id, importer) => {
        if (id.startsWith(MODULE_PREFIX)) return id;
        const name = importer?.startsWith(MODULE_PREFIX) && MODULE_IMPORT.exec(id)?.[1];
        return name && name in MODULES ? MODULE_PREFIX + name : null;
      },
      load: (id) => this.load(id),
      configureServer: (server) => {
        server.middlewares.use((req, res, next) => {
          const path = req.url?.split('?')[0] ?? '';
          const unsaved = this.readUnsaved(assetPath(path));
          if (unsaved !== undefined) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            return res.end(unsaved);
          }
          const isLatest = this.isPublic && path === '/';
          if (!isLatest && !path.startsWith(PAGE_PATH)) return next();
          const suffix = [STATE_PATH, PACKAGES_PATH, GAME_PATH].find((end) => path.endsWith(end));
          const id = isLatest
            ? ([...this.games.keys()].at(-1) ?? '')
            : path.slice(PAGE_PATH.length, suffix ? -suffix.length : undefined);
          const game = this.games.get(id);
          res.statusCode = game ? 200 : 404;
          const isPage = !game || !suffix || suffix === GAME_PATH;
          const type = isPage ? 'text/html' : 'application/json';
          res.setHeader('Content-Type', `${type}; charset=utf-8`);
          res.setHeader('Cache-Control', 'no-store');
          if (!game) res.end('This game was closed.');
          else if (suffix === PACKAGES_PATH) res.end(JSON.stringify(this.packages));
          else if (suffix === STATE_PATH) res.end(stateOf(game));
          else if (game.inEditor && !suffix) {
            res.end(inEditorSource.replace('{{game}}', PAGE_PATH + id + GAME_PATH));
          } else {
            const loader = `<style>${loaderStyle}</style>${EASEL_LOADER}`;
            res.end(pageSource.replace('{{id}}', id).replace('{{loader}}', loader));
          }
        });
      },
    };
  }

  /** Source of the modules that are not files of the project. */
  private load(id: string): string | null {
    if (!id.startsWith(MODULE_PREFIX)) return null;
    const name = id.slice(MODULE_PREFIX.length);
    if (name in MODULES) return MODULES[name]!;
    if (!name.startsWith(GAME_PREFIX)) return null;
    const gameId = name.slice(GAME_PREFIX.length);
    const game = this.games.get(gameId);
    // A phone keeps the scene it got, as it is tested apart from what is going on in the editor.
    const editorId = this.isPublic ? null : gameId;
    return game ? gameModule(game, existsSync(join(this.project, UI_ENTRY)), editorId) : null;
  }
}

/** What `editor-link.js` reads. The scene is JSON already. */
function stateOf({ scene, paused }: RunningGame): string {
  return `{"paused":${paused},"scene":${scene}}`;
}

/**
 * The module that starts a game.
 * @param editorId What this game is called when the editor changes it, or null if it never does.
 */
function gameModule(
  { project, scene, path = null, scripts, inEditor = false, paused }: RunningGame,
  hasUi: boolean,
  editorId: string | null,
): string {
  const entries = scripts
    .filter((path) => !path.startsWith(PUBLIC_FOLDER + packageMount + '/'))
    .map((path) => {
      const load = path.startsWith(PUBLIC_FOLDER)
        ? `loadPublicScript(${JSON.stringify(publicUrl(path))})`
        : `import(${JSON.stringify(`/${path}`)})`;
      return `{ path: ${JSON.stringify(path)}, load: () => ${load} }`;
    });
  const editor = `editor: {
    id: ${JSON.stringify(editorId)},
    url: ${JSON.stringify(PAGE_PATH + editorId + STATE_PATH)},
    packagesUrl: ${JSON.stringify(PAGE_PATH + editorId + PACKAGES_PATH)},
    listen: (event, listener) => import.meta.hot?.on(event, listener),
    send: (event, data) => import.meta.hot?.send(event, data),
  },`;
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
  path: ${JSON.stringify(path)},
  ${hasUi ? `loadUi: () => import('/${UI_ENTRY}'),` : ''}
  ${editorId === null ? '' : editor}
  ${inEditor ? `inEditor: { paused: ${paused} },` : ''}
  packageImports,
  scripts: [...packageScripts, ${entries.join(', ')}],
});
`;
}

/** The path below `public` that the path of an address stands for. */
function assetPath(url: string): string {
  try {
    return decodeURIComponent(url).slice(1);
  } catch {
    return '';
  }
}

function publicUrl(path: string): string {
  const parts = path.slice(PUBLIC_FOLDER.length).split('/');
  return `/${parts.map(encodeURIComponent).join('/')}`;
}
