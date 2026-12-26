/**
 * Tells the loading screen of a game how far it is, with events on the app:
 *
 * - `loading:start` (status, screen) before anything loads. `screen` is Game Settings ▸ Loading.
 * - `loading:progress` (status) when a stage begins and after each asset, script and the scene.
 * - `loading:end` (error) once the app or the new scene has started, or with the error that stopped it.
 *
 * `status` is `{ stage, progress, done, total, file, scene }`: the stage (`assets`, `scripts` or
 * `scene`), the share done from 0 to 1, the steps done and in all, the path that finished last, and
 * the path of the scene that a running game goes to, or '' at the start. Without a listener for the
 * first two, for example a Vue loading screen, Easel shows its own.
 *
 * @typedef {import('playcanvas').AppBase} Application
 * @typedef {import('./game-settings.js').GameSettings['loadingScreen']} Screen
 */

const loadingApps = new WeakSet();

/** True from `loading:start` until `loading:end`. */
export const isLoading = (app) => loadingApps.has(app);

/**
 * @param {Application} app
 * @param {Screen} screen
 * @param {number} total - The steps.
 * @param {string} [scene]
 */
export function reportLoading(app, screen, total, scene = '') {
  const stage = scene ? 'scene' : 'assets';
  const status = { stage, progress: 0, done: 0, total, file: '', scene };
  if (!app.hasEvent('loading:start') && !app.hasEvent('loading:progress')) {
    builtInScreen(app, screen);
  }
  loadingApps.add(app);
  app.fire('loading:start', { ...status }, { ...screen });
  const report = () => app.fire('loading:progress', { ...status });
  let ended = false;
  return {
    enter(stage) {
      status.stage = stage;
      report();
    },
    /** One more file was found. The share done never goes back. */
    expect() {
      status.total++;
    },
    advance(file) {
      status.done++;
      status.progress = Math.max(status.progress, status.done / status.total);
      if (file) status.file = file;
      report();
    },
    end(error) {
      if (ended) return;
      ended = true;
      loadingApps.delete(app);
      app.fire('loading:end', error);
    },
  };
}

/**
 * Shows the loading screen while a running game goes to another scene. It counts the files that the
 * engine loads meanwhile, and the start of the scene as one more step.
 * @param {Application} app
 * @param {Screen} screen
 * @param {string} path - The file of the scene below `public/`.
 * @returns {() => void} Hides it. Call this when the scene is there, or cannot be loaded.
 */
export function showSceneLoading(app, screen, path) {
  const { assets } = app;
  const loading = reportLoading(app, screen, 1, path);
  const onLoad = (asset) => loading.advance(asset.name);
  const onError = (_error, asset) => loading.advance(asset.name);
  assets.on('load:start', loading.expect);
  assets.on('load', onLoad);
  assets.on('error', onError);
  return () => {
    assets.off('load:start', loading.expect);
    assets.off('load', onLoad);
    assets.off('error', onError);
    loading.end();
  };
}

function builtInScreen(app, { title, background, accent, image }) {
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
    logo.src = import.meta.env.BASE_URL + image.split('/').map(encodeURIComponent).join('/');
    logo.alt = '';
    logo.style.maxWidth = '80%';
    logo.style.maxHeight = '50%';
    panel.append(logo);
  }
  const label = document.createElement('span');
  const bar = document.createElement('progress');
  bar.style.accentColor = accent;
  bar.style.width = 'min(320px, 80%)';
  bar.setAttribute('aria-label', title || 'Loading');
  const update = ({ progress }) => {
    bar.value = progress;
    label.textContent = `${title} ${Math.round(progress * 100)}%`;
  };
  update({ progress: 0 });
  panel.append(label, bar);
  document.body.append(panel);
  app.on('loading:progress', update);
  app.once('loading:end', () => {
    app.off('loading:progress', update);
    panel.remove();
  });
}
