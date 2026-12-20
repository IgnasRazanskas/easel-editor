import * as pc from 'playcanvas';
import { gameSettings } from './game-settings.js';
import { projectAssets } from './load-assets.js';
import { configureBatches } from './load-scene.js';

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
  const app = new pc.Application(canvas, {
    graphicsDevice,
    keyboard: input.keyboard ? new pc.Keyboard(window) : undefined,
    mouse: input.mouse ? new pc.Mouse(canvas) : undefined,
    touch: input.touch && pc.platform.touch ? new pc.TouchDevice(canvas) : undefined,
    gamepads: input.gamepads ? new pc.GamePads() : undefined,
    elementInput: input.elementInput
      ? new pc.ElementInput(canvas, { useMouse: input.mouse, useTouch: input.touch })
      : undefined,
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

/** All code runs in order, even a helper that exports nothing. */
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
  const screen = loadingScreen(settings.loadingScreen, settings.preload.length + order.size + 1);
  try {
    const assets = projectAssets(app);
    await assets.prepare();
    await Promise.all(
      settings.preload.map(async (path) => {
        const asset = await assets.load(path);
        asset.preload = true;
        screen.advance();
      }),
    );
    await registerScripts(app, gameConsole, order, local, screen);
    app.scene.ambientLight = new pc.Color(0.3, 0.3, 0.3);
    await loadScene();
    if (!app.root.findComponent('light')) addSun(app, settings.layers);
    app.start();
    screen.advance();
  } finally {
    screen.close();
  }
}

async function registerScripts(app, gameConsole, order, local, screen) {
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
    screen.advance();
  }
}

function loadingScreen({ title, background, accent, image }, total) {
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
  const progress = document.createElement('progress');
  progress.max = total;
  progress.value = 0;
  progress.style.accentColor = accent;
  progress.style.width = 'min(320px, 80%)';
  progress.setAttribute('aria-label', title || 'Loading');
  const update = () =>
    (label.textContent = `${title} ${Math.round((progress.value / total) * 100)}%`);
  update();
  panel.append(label, progress);
  document.body.append(panel);
  return {
    advance() {
      progress.value++;
      update();
    },
    close() {
      panel.remove();
    },
  };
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

function addSun(app, layers) {
  const sun = new pc.Entity('Sun', app);
  sun.addComponent('light', {
    type: 'directional',
    layers: layers.map(({ name }) => app.scene.layers.getLayerByName(name).id),
  });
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
