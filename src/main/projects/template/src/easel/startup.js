import * as pc from 'playcanvas';
import { gameSettings } from './game-settings.js';
import { projectAssets } from './load-assets.js';
import { configureBatches } from './load-scene.js';
import { initPhysics } from './physics.js';

export async function readGameSettings() {
  const response = await fetch(import.meta.env.BASE_URL + 'game-settings.json', {
    cache: 'no-store',
  });
  if (response.status === 404 || response.headers.get('content-type')?.includes('text/html')) {
    return gameSettings(); // older projects, including servers with an HTML fallback
  }
  if (!response.ok) throw new Error(`Could not read game-settings.json: ${response.status}`);
  return gameSettings(await response.json());
}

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
  app.once('destroy', () => window.removeEventListener('resize', resize));
  return app;
}

/**
 * Loads the preloaded assets, the scripts and the scene, then starts the app. All code runs in
 * order, even a helper that exports nothing. Progress goes to the loading screen as events on the
 * app, see {@link reportLoading}.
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

  const local = new Map(scripts.map(({ path, load }) => [path, load]));
  const order = new Set([...settings.scriptOrder, ...[...local.keys()].sort()]);
  const total = settings.preload.length + order.size + 1;
  const loading = reportLoading(app, settings.loadingScreen, total);
  try {
    const assets = projectAssets(app);
    await Promise.all([assets.prepare(), initPhysics(app)]);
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

/**
 * Tells the loading screen how far startup is, with events on the app:
 *
 * - `loading:start` (status, screen) before anything loads. `screen` is Game Settings ▸ Loading.
 * - `loading:progress` (status) when a stage begins and after each asset, script and the scene.
 * - `loading:end` (error) once the app has started, or with the error that stopped it.
 *
 * `status` is `{ stage, progress, done, total, file }`: the stage (`assets`, `scripts` or
 * `scene`), the share done from 0 to 1, the steps done and in all, and the path that finished
 * last. Without a listener for the first two, for example a Vue loading screen, Easel shows its own.
 */
function reportLoading(app, screen, total) {
  const status = { stage: 'assets', progress: 0, done: 0, total, file: '' };
  if (!app.hasEvent('loading:start') && !app.hasEvent('loading:progress')) {
    builtInScreen(app, screen, total);
  }
  app.fire('loading:start', { ...status }, { ...screen });
  const report = () => app.fire('loading:progress', { ...status });
  let ended = false;
  return {
    enter(stage) {
      status.stage = stage;
      report();
    },
    advance(file) {
      status.done++;
      status.progress = status.done / total;
      if (file) status.file = file;
      report();
    },
    end(error) {
      if (ended) return;
      ended = true;
      app.fire('loading:end', error);
    },
  };
}

function builtInScreen(app, { title, background, accent, image }, total) {
  const panel = document.createElement('div');
  panel.id = 'loading-screen';
  Object.assign(panel.style, {
    position: 'fixed',
    inset: '0',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    alignItems: 'center',
    justifyContent: 'center',
    background,
    color: 'white',
    font: '16px system-ui',
    textAlign: 'center',
  });
  if (image) {
    const logo = document.createElement('img');
    logo.src = publicUrl('public/' + image);
    logo.alt = '';
    logo.style.maxWidth = '80%';
    logo.style.maxHeight = '50%';
    panel.append(logo);
  }
  const label = document.createElement('span');
  const bar = document.createElement('progress');
  bar.max = total;
  bar.style.accentColor = accent;
  bar.style.width = 'min(320px, 80%)';
  bar.setAttribute('aria-label', title || 'Loading');
  const update = ({ done, progress }) => {
    bar.value = done;
    label.textContent = `${title} ${Math.round(progress * 100)}%`;
  };
  update({ done: 0, progress: 0 });
  panel.append(label, bar);
  document.body.append(panel);
  app.on('loading:progress', update);
  app.once('loading:end', () => {
    app.off('loading:progress', update);
    panel.remove();
  });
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
