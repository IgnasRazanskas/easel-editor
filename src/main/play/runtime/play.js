import * as pc from 'playcanvas';

/**
 * Runs a game in a play window. Vite serves this file to the window, see `play-server.ts`.
 *
 * @typedef {object} Game
 * @property {(app: pc.AppBase, scene: object) => Promise<pc.Entity>} addScene - The scene loader
 *   that new projects come with.
 * @property {string} project - Name of the project.
 * @property {object} scene - The parsed scene file.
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
    const app = new pc.Application(canvas, {
      keyboard: new pc.Keyboard(window),
      mouse: new pc.Mouse(canvas),
      touch: pc.platform.touch ? new pc.TouchDevice(canvas) : undefined,
      gamepads: new pc.GamePads(),
      elementInput: new pc.ElementInput(canvas),
    });
    app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
    app.setCanvasResolution(pc.RESOLUTION_AUTO);
    app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio, 2);
    window.addEventListener('resize', () => app.resizeCanvas());
    await startGame(app, game, message);
    canvas.focus();
  } catch (error) {
    console.error(error);
    message.textContent = `Could not start the game: ${error.message}\nSee the console below.`;
  }
}

/**
 * Loads the scripts and the scene into an app.
 * @param {pc.AppBase} app
 * @param {Game} game
 * @param {HTMLElement} message - Shows what keeps the game from being visible.
 */
export async function startGame(
  app,
  { addScene, scene, scripts, console: gameConsole },
  message,
) {
  // Classic scripts expect the engine and the running app here.
  window.pc = { ...pc, app };
  await registerScripts(app, scripts, gameConsole);
  addLights(app);
  app.start();
  await addScene(app, scene);

  // Scripts can add, enable and remove cameras at any time.
  const update = () => {
    const isVisible = app.systems.camera.cameras.length > 0;
    const text = isVisible ? '' : 'No camera is rendering.\nAdd a Camera to the scene.';
    if (message.textContent !== text) message.textContent = text;
  };
  update();
  app.on('update', update);
}

/** One broken script should not keep the others from running. */
async function registerScripts(app, scripts, gameConsole) {
  const results = await Promise.allSettled(scripts.map((script) => script.load()));
  results.forEach((result, i) => {
    if (result.status === 'rejected') {
      console.error(`Could not load ${scripts[i].path}:`, result.reason);
      return;
    }
    const types = [...new Set(Object.values(result.value).filter(isScriptType))];
    for (const type of types) {
      // Some files register their scripts themselves, or export those of another file.
      if (!app.scripts.has(type)) app.scripts.add(type);
    }
    gameConsole?.addScriptFile(scripts[i].path, types);
  });
}

function isScriptType(value) {
  return value?.prototype instanceof pc.Script;
}

/** Scenes have no lights of their own yet, so use the ones new projects start with. */
function addLights(app) {
  app.scene.ambientLight = new pc.Color(0.3, 0.3, 0.3);
  const sun = new pc.Entity('Sun', app);
  sun.addComponent('light', { type: 'directional' });
  sun.setEulerAngles(45, 30, 0);
  app.root.addChild(sun);
}

/**
 * Loads a script from the `public` folder, which Vite serves as it is. Like in the PlayCanvas
 * editor, `.mjs` files are modules and all others are classic scripts.
 * @param {string} url
 */
export async function loadPublicScript(url) {
  // With a complete address, Vite leaves the import alone.
  if (url.endsWith('.mjs')) return import(/* @vite-ignore */ new URL(url, location.href).href);
  await new Promise((resolve, reject) => {
    const element = document.createElement('script');
    element.src = url;
    element.onload = resolve;
    element.onerror = () => reject(new Error(`${url} could not be loaded`));
    document.head.append(element);
  });
  return {}; // it registered its scripts itself
}
