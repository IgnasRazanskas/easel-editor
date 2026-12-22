import { projectAssets, applyMaterial } from '../../projects/template/src/easel/load-assets.js';

/**
 * Brings changes in the editor to the game while it runs. The server only says that something
 * changed, and the page then asks for what it is now. So it skips what is old already when changes
 * come faster than it can apply them, for example while an object is dragged.
 */
export class EditorLink {
  /** What to ask for. At first the scene, which can have changed while the game was loading. */
  isSceneOld = true;
  materials = new Set();
  game = null;
  isBusy = false;

  /**
   * @param {object} options
   * @param {string} options.id - What the server calls this game.
   * @param {string} options.url - Where the server tells the state of this game.
   * @param {(event: string, listener: (data: object) => void) => void} options.listen
   */
  constructor({ id, url, listen }) {
    this.url = url;
    listen('easel:play', (data) => {
      if (data.id !== id) return;
      this.isSceneOld = true;
      this.run();
    });
    listen('easel:material', ({ path }) => {
      this.materials.add(path);
      this.run();
    });
  }

  /**
   * Call this when the game has started.
   * @param {object} game
   * @param {import('playcanvas').AppBase} game.app
   * @param {import('./live.js').LiveScene} game.live
   * @param {() => void} game.onChange - Called after changes, also while the game is paused.
   * @param {(isPaused: boolean) => void} game.setPaused - Called with what it is already too.
   */
  start(game) {
    this.game = game;
    return this.run();
  }

  async run() {
    if (this.isBusy || !this.game) return;
    this.isBusy = true;
    while (this.isSceneOld || this.materials.size > 0) {
      try {
        await this.apply();
      } catch (error) {
        console.error('Could not show a change from the editor:', error);
      }
    }
    this.isBusy = false;
  }

  async apply() {
    const { app, live, onChange, setPaused } = this.game;
    const paths = [...this.materials];
    this.materials.clear();
    for (const path of paths) await updateMaterial(app, path);
    if (this.isSceneOld) {
      this.isSceneOld = false;
      const response = await fetch(this.url, { cache: 'no-store' });
      if (!response.ok) return; // the window is closing
      const { scene, paused } = await response.json();
      // It stands still before anything moves, and only goes on when everything is in place.
      if (paused) setPaused(true);
      try {
        await live.update(scene);
      } finally {
        if (!paused) setPaused(false);
      }
    }
    onChange();
  }
}

/** Everything that is drawn with a material keeps using the same one. */
async function updateMaterial(app, path) {
  const assets = projectAssets(app);
  const asset = app.assets.find(path);
  if (!asset?.resource) return; // the game does not use it, or not yet
  const response = await fetch(assets.urlOf(path), { cache: 'no-store' });
  if (!response.ok) throw new Error(`${path}: status ${response.status}`);
  const file = await response.json();
  applyMaterial(asset.resource, file, await assets.loadTextures(file));
}
