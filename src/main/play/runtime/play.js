import {
  start,
  readGameSettings,
  createApplication,
} from '../../projects/template/src/easel/startup.js';
import {
  createFileLinks,
  EditorLink,
  followPackages,
  followServer,
  sendMessages,
} from './editor-link.js';
import { LiveScene } from './live.js';
import { setPaused } from './pause.js';

/**
 * Runs a game in a play window. Vite serves this file to the window, see `play-server.ts`.
 *
 * @typedef {import('playcanvas').AppBase} Application
 * @typedef {object} Game
 * @property {import('../../projects/template/src/easel/game-settings.js').GameSettings} [settings]
 * @property {(app: Application, scene: object, path?: string | null) => Promise<import('playcanvas').Entity>} addScene - The scene loader
 *   that new projects come with.
 * @property {string} project - Name of the project.
 * @property {Record<string, string>} packageImports - Linked modules for public scripts.
 * @property {object} scene - The parsed scene file.
 * @property {string | null} [path] - That file below `public/`. The scene can have changes that are not in it.
 * @property {() => Promise<GameUi>} [loadUi] - The project's `src/ui/index.js`.
 * @property {{ path: string, load: () => Promise<object> }[]} scripts - Files with scripts in them.
 * @property {GameConsole} [console] - The console of the window, see `console.js`, which tells by
 *   their scripts who printed what.
 * @property {ConstructorParameters<typeof EditorLink>[0] & {
 *   serverUrl: string,
 *   packagesUrl: string,
 *   send: (event: string, data: object) => void,
 * }} [editor] - Where changes in the editor come from, and messages for its Console panel go to, for
 *   games that follow it.
 *
 * @typedef {object} GameConsole
 * @property {(listener: (message: import('./console.js').Message) => void) => void} onMessage
 * @property {(links: import('./console.js').FileLinks) => void} linkFiles
 * @property {(path: string, types: Function[]) => void} addScriptFile
 * @property {(state: import('../../../shared/game-server').GameServerState) => void} showServer -
 *   Shows what the multiplayer server of the project prints.
 * @property {(consoles: import('../../../shared/package-play').ConsoleInPlay[]) => void} showPackages -
 *   Shows what packages print.
 *
 * @typedef {object} GameUi
 * @property {(app: Application) => void} mountUi
 * @property {(screen: object) => void} [showLoading] - Shows the loading screen before the app
 *   exists. Projects made before it only have `mountUi`.
 */

/** @param {Game} game */
export async function play(game) {
  if (game.editor && game.console) {
    sendMessages(game.console, game.editor);
    game.console.linkFiles(createFileLinks(game.editor));
  }
  document.title = `${game.scene.name} - ${game.project}`;
  const canvas = document.getElementById('game');
  const message = document.getElementById('message');
  // It listens from the start, so no change is missed while the game loads.
  const editor = game.editor && new EditorLink(game.editor);
  try {
    if (game.editor) {
      const button = document.getElementById('start-now');
      await waitForEditor(game.editor, game.console, message, button);
    }
    // The interface downloads with the settings, so its loading screen can show first.
    const loadingUi = loadUi(game);
    const settings = await readGameSettings();
    Object.assign(settings.importMap.imports, game.packageImports);
    const ui = await loadingUi;
    runUi(() => ui?.showLoading?.(settings.loadingScreen));
    const app = await createApplication(canvas, settings);
    if (ui) runUi(() => ui.mountUi(app));
    const running = await startGame(app, { ...game, settings }, message);
    canvas.focus();
    const note = document.getElementById('paused');
    void editor?.start({
      app,
      ...running,
      setPaused: (isPaused) => {
        setPaused(app, isPaused);
        note.hidden = !isPaused;
      },
    });
  } catch (error) {
    console.error(error);
    message.textContent = `Could not start the game: ${error.message}\nSee the console below.`;
  }
}

/**
 * Waits while packages get ready for the game, and while the multiplayer server is built, as scripts
 * connect to it when the game starts. From then on, the console shows what they print.
 * @param {Game['editor']} link
 * @param {GameConsole | undefined} gameConsole
 * @param {HTMLElement} message - Shows what the game waits for.
 * @param {HTMLElement} button - Starts the game without waiting for the packages.
 */
export async function waitForEditor(link, gameConsole, message, button) {
  let isWaiting = true;
  let packages = null;
  let server = null;
  const show = () => {
    if (!isWaiting) return;
    message.textContent = [packages, server].filter(Boolean).join('\n\n') || 'Loading…';
    button.hidden = !packages;
  };

  const skipped = new Promise((resolve) => {
    button.addEventListener('click', () => {
      link.send('easel:skip', { id: link.id });
      resolve();
    });
  });
  let known = [];
  const ready = followPackages(link, ({ waiting, problems, consoles }) => {
    gameConsole?.showPackages(consoles);
    for (const problem of problems) if (!known.includes(problem)) console.error(problem);
    known = problems;
    packages = waiting;
    show();
  });
  let problem = null;
  const built = followServer(link, (state) => {
    gameConsole?.showServer(state);
    if (state.problem && state.problem !== problem) {
      console.error(`The multiplayer server stopped. ${state.problem}`);
    }
    problem = state.problem;
    const text =
      'Waiting for the multiplayer server to be built…\nThe console below shows what it prints.';
    server = state.status === 'starting' ? text : null;
    show();
  });

  await Promise.race([ready, skipped]);
  packages = null;
  show();
  await built;
  isWaiting = false;
  button.hidden = true;
  message.textContent = 'Loading…';
}

/** The game runs without its interface if that is broken. */
async function loadUi(game) {
  try {
    return (await game.loadUi?.()) ?? null;
  } catch (error) {
    console.error('Could not start the game UI:', error);
    return null;
  }
}

function runUi(action) {
  try {
    action();
  } catch (error) {
    console.error('Could not start the game UI:', error);
  }
}

/**
 * Loads the scripts and the scene into an app.
 * @param {Application} app
 * @param {Game} game
 * @param {HTMLElement} message - Shows what keeps the game from being visible.
 * @returns {Promise<{ live: LiveScene, onChange: () => void }>} To change the scene while it runs.
 */
export async function startGame(
  app,
  { addScene, scene, path = null, scripts, settings, console: gameConsole },
  message,
) {
  let live;
  const loadScene = async () => {
    live = new LiveScene(app, await addScene(app, scene, path), scene, path);
  };
  await start(app, settings, scripts, loadScene, gameConsole);

  // Scripts can add, enable and remove cameras at any time.
  const update = () => {
    const isVisible = app.systems.camera.cameras.length > 0;
    const text = isVisible ? '' : 'No camera is rendering.\nAdd a Camera to the scene.';
    if (message.textContent !== text) message.textContent = text;
  };
  update();
  app.on('update', update);
  return { live, onChange: update };
}
