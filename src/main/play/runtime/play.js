import {
  start,
  readGameSettings,
  createApplication,
} from '../../projects/template/src/easel/startup.js';
import { isLoading } from '../../projects/template/src/easel/loading.js';
import { keepStaticApart } from '../../projects/template/src/easel/static-objects.js';
import {
  createFileLinks,
  EditorControls,
  EditorLink,
  followPackages,
  reportMouseLock,
  sendMessages,
} from './editor-link.js';
import { LiveScene } from './live.js';
import { LiveView } from './live-view.js';
import { setPaused, stepFrame } from './pause.js';
import { SceneView } from './scene-view.js';
import { watchStatic } from './static-watch.js';

/**
 * Runs a game in a play window, or in the Game panel of the editor. Vite serves this file to the window, see `play-server.ts`.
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
 *   packagesUrl: string,
 *   send: (event: string, data: object) => void,
 * }} [editor] - Where changes in the editor come from, and messages for its Console panel go to, for
 *   games that follow it.
 * @property {{ paused: boolean } | null} [inEditor] - Only for the game of Play in Editor, which does
 *   not follow what is edited: whether it waits from the start.
 *
 * @typedef {object} GameConsole
 * @property {(listener: (message: import('./console.js').Message) => void) => void} onMessage
 * @property {(links: import('./console.js').FileLinks) => void} linkFiles
 * @property {(app: Application) => void} measure - Shows what the frames of the app cost.
 * @property {(path: string, types: Function[]) => void} addScriptFile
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
  if (game.editor && game.inEditor) reportMouseLock(game.editor);
  document.title = `${game.scene.name} - ${game.project}`;
  const canvas = document.getElementById('game');
  const message = document.getElementById('message');
  const loader = document.getElementById('loader');
  // It listens from the start, so no change is missed while the game loads.
  const editor =
    game.editor &&
    (game.inEditor
      ? new EditorControls({ ...game.editor, ...game.inEditor })
      : new EditorLink(game.editor));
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
    game.console?.measure(app);
    if (ui) runUi(() => ui.mountUi(app));
    const running = await startGame(app, { ...game, settings }, message);
    loader.remove();
    // In the editor, the user can be typing somewhere else by now.
    if (!game.inEditor || parent.document.hasFocus()) canvas.focus();
    const note = document.getElementById('paused');
    void editor?.start({
      app,
      ...running,
      setPaused: (isPaused) => {
        setPaused(app, isPaused);
        // The editor shows it above the game already.
        note.hidden = !isPaused || Boolean(game.inEditor);
      },
      step: () => stepFrame(app),
    });
  } catch (error) {
    console.error(error);
    loader.remove();
    message.textContent = `Could not start the game: ${error.message}\nSee the console below.`;
  }
}

/**
 * Waits while packages get ready for the game. From then on, the console shows what they print.
 * @param {Game['editor']} link
 * @param {GameConsole | undefined} gameConsole
 * @param {HTMLElement} message - Shows what the game waits for.
 * @param {HTMLElement} button - Starts the game without waiting.
 */
export async function waitForEditor(link, gameConsole, message, button) {
  let isWaiting = true;
  const show = (waiting) => {
    if (!isWaiting) return;
    message.textContent = waiting ?? 'Loading…';
    button.hidden = waiting === null;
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
    show(waiting);
  });

  await Promise.race([ready, skipped]);
  show(null);
  isWaiting = false;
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
 * @returns {Promise<{
 *   live: LiveScene,
 *   view: LiveView | null,
 *   sceneView: SceneView | null,
 *   onChange: () => void,
 * }>} To change the scene while it runs, and to look at it in the editor.
 */
export async function startGame(
  app,
  { addScene, scene, path = null, scripts, settings, inEditor = null, console: gameConsole },
  message,
) {
  let live;
  const loadScene = async () => {
    live = new LiveScene(app, await addScene(app, scene, path), scene, path);
  };
  // The user can select and move them there while the game runs.
  if (inEditor) keepStaticApart(app);
  const view = inEditor ? new LiveView(app) : null;
  watchStatic(app, inEditor !== null);
  await start(app, settings, scripts, loadScene, gameConsole);

  // Scripts can add, enable and remove cameras at any time.
  const update = () => {
    // Between two scenes there is none.
    const isVisible = app.systems.camera.cameras.length > 0 || isLoading(app);
    const text = isVisible ? '' : 'No camera is rendering.\nAdd a Camera to the scene.';
    if (message.textContent !== text) message.textContent = text;
  };
  update();
  app.on('update', update);
  const pictures = parent.easelPictures; // see in-editor.html
  const sceneView = view && pictures ? new SceneView(app, view, pictures) : null;
  return { live, view, sceneView, onChange: update };
}
