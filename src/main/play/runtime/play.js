import {
  start,
  readGameSettings,
  createApplication,
} from '../../projects/template/src/easel/startup.js';

/**
 * Runs a game in a play window. Vite serves this file to the window, see `play-server.ts`.
 *
 * @typedef {import('playcanvas').AppBase} Application
 * @typedef {object} Game
 * @property {import('../../projects/template/src/easel/game-settings.js').GameSettings} [settings]
 * @property {(app: Application, scene: object) => Promise<import('playcanvas').Entity>} addScene - The scene loader
 *   that new projects come with.
 * @property {string} project - Name of the project.
 * @property {object} scene - The parsed scene file.
 * @property {() => Promise<{ mountUi: (app: Application) => void }>} [loadUi]
 * @property {{ path: string, load: () => Promise<object> }[]} scripts - Files with scripts in them.
 * @property {{ addScriptFile: (path: string, types: Function[]) => void }} [console] - The console
 *   of the window, see `console.js`, which tells by their scripts who printed what.
 */

/** @param {Game} game */
export async function play(game) {
  document.title = `${game.scene.name} - ${game.project}`;
  const canvas = document.getElementById('game');
  const message = document.getElementById('message');
  try {
    const settings = await readGameSettings();
    const app = await createApplication(canvas, settings);
    if (game.loadUi) {
      try {
        const { mountUi } = await game.loadUi();
        mountUi(app);
      } catch (error) {
        console.error('Could not start the game UI:', error);
      }
    }
    await startGame(app, { ...game, settings }, message);
    canvas.focus();
  } catch (error) {
    console.error(error);
    message.textContent = `Could not start the game: ${error.message}\nSee the console below.`;
  }
}

/**
 * Loads the scripts and the scene into an app.
 * @param {Application} app
 * @param {Game} game
 * @param {HTMLElement} message - Shows what keeps the game from being visible.
 */
export async function startGame(
  app,
  { addScene, scene, scripts, settings, console: gameConsole },
  message,
) {
  await start(app, settings, scripts, () => addScene(app, scene), gameConsole);

  // Scripts can add, enable and remove cameras at any time.
  const update = () => {
    const isVisible = app.systems.camera.cameras.length > 0;
    const text = isVisible ? '' : 'No camera is rendering.\nAdd a Camera to the scene.';
    if (message.textContent !== text) message.textContent = text;
  };
  update();
  app.on('update', update);
}
