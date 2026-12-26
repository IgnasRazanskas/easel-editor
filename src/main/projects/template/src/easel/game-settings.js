export const RESERVED_LAYERS = ['Depth', 'Skybox', 'Immediate', 'UI'];
export const TRANSPARENT_SORTS = ['back-to-front', 'front-to-back', 'manual', 'none'];
/** How often physics, rules and prediction can run in a second. The first one is the default. */
export const TICK_RATES = [60, 30];

function renderLayers(entries) {
  const layers = [];
  const used = new Set(RESERVED_LAYERS);
  for (const layer of Array.isArray(entries) ? entries : []) {
    const name = typeof layer?.name === 'string' ? layer.name.trim() : '';
    if (!name || used.has(name)) continue;
    used.add(name);
    const transparentSort = TRANSPARENT_SORTS.includes(layer.transparentSort)
      ? layer.transparentSort
      : 'back-to-front';
    layers.push({ name, transparentSort });
  }
  if (!used.has('World')) layers.unshift({ name: 'World', transparentSort: 'back-to-front' });
  return layers;
}

function batchGroups(entries) {
  const groups = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
    if (!name || groups.has(name)) continue;
    const size = entry.maxAabbSize;
    groups.set(name, {
      name,
      dynamic: entry.dynamic === true,
      maxAabbSize: Number.isFinite(size) && size > 0 ? size : 100,
    });
  }
  return [...groups.values()];
}

/** Keep only real paths and URLs, in the order of their first occurrence. */
export function paths(value) {
  return Array.isArray(value)
    ? [...new Set(value.filter((path) => typeof path === 'string' && path))]
    : [];
}

/** Labels for runs of scripts in the editor. The order to load them in is `scriptOrder` alone. */
function scriptGroups(entries) {
  const groups = new Map();
  const grouped = new Set();
  for (const entry of Array.isArray(entries) ? entries : []) {
    const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
    if (!name || groups.has(name)) continue;
    const scripts = paths(entry.scripts).filter((path) => !grouped.has(path));
    for (const path of scripts) grouped.add(path);
    // Only an empty group needs to say where it is.
    const before = !scripts.length && typeof entry.before === 'string' && entry.before;
    groups.set(name, { name, scripts, ...(before ? { before } : {}) });
  }
  return [...groups.values()];
}

export function validImports(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([name, url]) =>
        name &&
        name !== 'playcanvas' &&
        typeof url === 'string' &&
        (/^\/(?!\/)/.test(url) || (/^https?:\/\//.test(url) && URL.canParse(url))) &&
        (!name.endsWith('/') || url.endsWith('/')),
    )
  );
}

/**
 * Reads `public/game-settings.json` in the game. Without the engine, so the loading screen can use
 * the settings while the engine downloads.
 */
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

/** Shared by the editor and game so old projects and incomplete files get the same defaults. */
export function gameSettings(file) {
  const size = (n, fallback) => (Number.isInteger(n) && n >= 1 && n <= 16384 ? n : fallback);
  const input = file?.input;
  const screen = file?.loadingScreen;
  const color = (value, fallback) =>
    typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  return {
    icon: typeof file?.icon === 'string' ? file.icon : '',
    layers: renderLayers(file?.layers),
    batchGroups: batchGroups(file?.batchGroups),
    preload: paths(file?.preload),
    loadingScreen: {
      title: typeof screen?.title === 'string' ? screen.title : 'Loading…',
      image: typeof screen?.image === 'string' ? screen.image : '',
      background: color(screen?.background, '#111214'),
      accent: color(screen?.accent, '#3b82f6'),
    },
    scriptOrder: paths(file?.scriptOrder),
    scriptGroups: scriptGroups(file?.scriptGroups),
    importMap: { imports: validImports(file?.importMap?.imports) ? file.importMap.imports : {} },
    width: size(file?.width, 1280),
    height: size(file?.height, 720),
    resolution: file?.resolution === 'fixed' ? 'fixed' : 'auto',
    fillMode: ['none', 'keep-aspect'].includes(file?.fillMode) ? file.fillMode : 'fill-window',
    antialias: file?.antialias !== false,
    maxPixelRatio:
      Number.isFinite(file?.maxPixelRatio) && file.maxPixelRatio >= 0.1 && file.maxPixelRatio <= 8
        ? file.maxPixelRatio
        : 2,
    graphics: file?.graphics === 'webgpu' ? 'webgpu' : 'webgl2',
    tickRate: TICK_RATES.includes(file?.tickRate) ? file.tickRate : TICK_RATES[0],
    input: {
      keyboard: input?.keyboard !== false,
      mouse: input?.mouse !== false,
      touch: input?.touch !== false,
      gamepads: input?.gamepads !== false,
      elementInput: input?.elementInput !== false,
    },
  };
}
