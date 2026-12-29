import * as pc from 'playcanvas';
import { gameSettings } from './game-settings.js';
import { projectAssets } from './load-assets.js';
import { configureBatches } from './load-scene.js';
import { reportLoading } from './loading.js';
import { startPackages } from './package-runtime.js';
import { initPhysics } from './physics.js';
import { extendElements } from './ui-shapes.js';

export { readGameSettings } from './game-settings.js';

/** @param {HTMLCanvasElement} canvas
 * @param {import('./game-settings.js').GameSettings} settings */
export async function createApplication(canvas, settings) {
  const { graphics, antialias, input, width, height, resolution, fillMode, maxPixelRatio } =
    settings;
  const graphicsDevice = await pc.createGraphicsDevice(canvas, {
    deviceTypes: [graphics],
    antialias,
    alpha: false,
  });
  // Both devices listen on window. Give Elements first chance at an input event.
  const elementInput = input.elementInput
    ? new pc.ElementInput(canvas, { useMouse: input.mouse, useTouch: input.touch })
    : undefined;
  const app = new pc.Application(canvas, {
    graphicsDevice,
    keyboard: input.keyboard ? new pc.Keyboard(window) : undefined,
    mouse: input.mouse ? new pc.Mouse(canvas) : undefined,
    touch: input.touch && pc.platform.touch ? new pc.TouchDevice(canvas) : undefined,
    gamepads: input.gamepads ? new pc.GamePads() : undefined,
    elementInput,
  });
  graphicsDevice.maxPixelRatio = maxPixelRatio;
  extendElements(); // also those that scripts add
  // KEEP_ASPECT measures the drawing buffer. Seed it before sizing the canvas in CSS.
  app.setCanvasResolution(pc.RESOLUTION_FIXED, width, height);
  const modes = {
    'fill-window': pc.FILLMODE_FILL_WINDOW,
    'keep-aspect': pc.FILLMODE_KEEP_ASPECT,
    none: pc.FILLMODE_NONE,
  };
  app.setCanvasFillMode(modes[fillMode], width, height);
  if (resolution === 'auto') app.setCanvasResolution(pc.RESOLUTION_AUTO);
  const resize = () => app.resizeCanvas(width, height);
  window.addEventListener('resize', resize);
  const undoSteadyLock = steadyPointerLock();
  app.once('destroy', () => {
    window.removeEventListener('resize', resize);
    undoSteadyLock();
  });
  return app;
}

/**
 * Keeps the view of a game from jumping while the mouse is locked. On Windows, browsers move the hidden
 * cursor back to the middle of the window whenever it comes near the edge, and can count that as
 * movement of the mouse. They do not need to if they read the mouse itself, so every lock asks for that,
 * also the one of `app.mouse`. Code that sets `unadjustedMovement` decides for itself.
 * @returns {() => void} Undoes it.
 */
function steadyPointerLock() {
  const { prototype } = Element;
  const request = prototype.requestPointerLock;
  if (pc.platform.name !== 'windows' || !request) return () => {};
  const steady = function (options) {
    if (options?.unadjustedMovement !== undefined) return request.call(this, options);
    // Older browsers return nothing.
    return request.call(this, { ...options, unadjustedMovement: true })?.catch((error) => {
      if (error.name !== 'NotSupportedError') throw error;
      return request.call(this, options);
    });
  };
  prototype.requestPointerLock = steady;
  return () => {
    if (prototype.requestPointerLock === steady) prototype.requestPointerLock = request;
  };
}

/**
 * Loads the preloaded assets, the scripts and the scene, then starts the app. All code runs in
 * order, even a helper that exports nothing. Progress goes to the loading screen as events on the
 * app, see `loading.js`.
 */
export async function start(app, settings = gameSettings(), scripts, loadScene, gameConsole) {
  window.pc = { ...pc, app };
  configureLayers(app, settings.layers);
  configureBatches(app, settings.batchGroups);
  const map = document.createElement('script');
  map.type = 'importmap';
  const imports = { ...settings.importMap.imports };
  // Standalone public modules must see the same classes as the bundled app.
  if (!document.querySelector('script[type="importmap"]')) {
    const source = `export const { ${Object.keys(pc).join(',')} } = window.pc;`;
    imports.playcanvas = 'data:text/javascript,' + encodeURIComponent(source);
  }
  map.textContent = JSON.stringify({ imports });
  document.head.append(map);

  const packages = scripts.filter((entry) => entry.package);
  const local = new Map(
    scripts.filter((entry) => !entry.package).map(({ path, load }) => [path, load]),
  );
  const order = new Set([...settings.scriptOrder, ...[...local.keys()].sort()]);
  const total = settings.preload.length + order.size + 1;
  const loading = reportLoading(app, settings.loadingScreen, total);
  // Splats read from the graphics card while they load. Without a real one, WebGL can keep the answer
  // until it is asked for something at once, and nothing is drawn yet. Only a flush is not enough.
  const asking = setInterval(() => app.graphicsDevice?.gl?.getError(), 100);
  try {
    const assets = projectAssets(app);
    // Before physics, so what packages move is there before the bodies that follow it.
    await startPackages(app, packages, settings);
    await Promise.all([assets.prepare(), initPhysics(app, settings.tickRate)]);
    await Promise.all(
      settings.preload.map(async (path) => {
        const asset = await assets.load(path);
        asset.preload = true;
        loading.advance(path);
      }),
    );
    loading.enter('scripts');
    await registerScripts(app, gameConsole, order, local, loading);
    loading.enter('scene');
    await loadScene();
    app.start();
    loading.advance();
    loading.end();
  } catch (error) {
    loading.end(error);
    throw error;
  } finally {
    clearInterval(asking);
  }
}

async function registerScripts(app, gameConsole, order, local, loading) {
  for (const path of order) {
    try {
      const load = local.get(path);
      let module;
      if (load) module = await load();
      else if (/^https?:\/\//.test(path)) module = await loadPublicScript(path);
      else if (/^public\/.+\.m?js$/.test(path)) module = await loadPublicScript(publicUrl(path));
      else throw new Error('Script file not found');
      const types = [...new Set(Object.values(module).filter(isScriptType))];
      for (const type of types) {
        if (!app.scripts.has(type)) app.scripts.add(type);
      }
      gameConsole?.addScriptFile(path, types);
    } catch (error) {
      console.error(`Could not load ${path}:`, error);
    }
    loading.advance(path);
  }
}

export function publicUrl(path) {
  return (
    import.meta.env.BASE_URL +
    path.slice('public/'.length).split('/').map(encodeURIComponent).join('/')
  );
}

function isScriptType(value) {
  return value?.prototype instanceof pc.Script;
}

/** Keep the engine's depth and skybox passes inside World, and UI and gizmos last. */
function configureLayers(app, layers) {
  const modes = {
    'back-to-front': pc.SORTMODE_BACK2FRONT,
    'front-to-back': pc.SORTMODE_FRONT2BACK,
    manual: pc.SORTMODE_MANUAL,
    none: pc.SORTMODE_NONE,
  };
  const composition = app.scene.layers;
  const world = composition.getLayerById(pc.LAYERID_WORLD);
  let index = composition.getOpaqueIndex(world);
  for (const { name, transparentSort } of layers) {
    const layer = name === 'World' ? world : new pc.Layer({ name });
    layer.transparentSortMode = modes[transparentSort];
    if (layer !== world) composition.insert(layer, index);
    index = composition.getTransparentIndex(layer) + 1;
  }
}

/**
 * Loads a script from the `public` folder, which Vite serves as it is. Like in the PlayCanvas
 * editor, `.mjs` files are modules and all others are classic scripts.
 * @param {string} url
 */
export async function loadPublicScript(url) {
  // With a complete address, Vite leaves the import alone.
  if (new URL(url, location.href).pathname.endsWith('.mjs'))
    return import(/* @vite-ignore */ new URL(url, location.href).href);
  await new Promise((resolve, reject) => {
    const element = document.createElement('script');
    element.src = url;
    element.onload = resolve;
    element.onerror = () => reject(new Error(`${url} could not be loaded`));
    document.head.append(element);
  });
  return {}; // it registered its scripts itself
}
