import { projectAssets, applyMaterial } from '../../projects/template/src/easel/load-assets.js';
import { replaceProfile } from '../../projects/template/src/easel/post-processing.js';
import { isSameStack } from './stack.js';

/**
 * Brings changes in the editor to the game while it runs. The server only says that something
 * changed, and the page then asks for what it is now. So it skips what is old already when changes
 * come faster than it can apply them, for example while an object is dragged.
 */
export class EditorLink {
  /** What to ask for. At first the scene, which can have changed while the game was loading. */
  isSceneOld = true;
  /** The paths of materials and post-processing profiles that changed. */
  assets = new Set();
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
    listen('easel:asset', ({ path }) => {
      this.assets.add(path);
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
    while (this.isSceneOld || this.assets.size > 0) {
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
    const paths = [...this.assets];
    this.assets.clear();
    for (const path of paths) await reloadAsset(app, path);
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

/**
 * Tells the editor whether the game of Play in Editor has locked the mouse, now and with every change.
 * While it has, `Shift`+`Space` is for the game.
 * @param {{ id: string, send: (event: string, data: object) => void }} link
 */
export function reportMouseLock({ id, send }) {
  const report = () =>
    send('easel:mouse-lock', { id, isLocked: Boolean(document.pointerLockElement) });
  document.addEventListener('pointerlockchange', report);
  report(); // the page can have loaded again while it was locked
}

/**
 * Holds the game of Play in Editor and runs single frames of it, for the buttons of the editor, and
 * tells the editor what is in it. Unlike one with an {@link EditorLink}, that game does not follow the
 * scene that is edited.
 */
export class EditorControls {
  game = null;
  /** Requests are answered one after the other. */
  answered = Promise.resolve();

  /**
   * @param {object} options
   * @param {string} options.id - What the server calls this game.
   * @param {boolean} options.paused - Whether it waits from the start.
   * @param {(event: string, listener: (data: object) => void) => void} options.listen
   * @param {(event: string, data: object) => void} options.send
   */
  constructor({ id, paused, listen, send }) {
    this.paused = paused;
    /** Another one every time the page loads. */
    this.session = crypto.randomUUID();
    this.send = (data) => send('easel:live', { id, session: this.session, ...data });
    listen('easel:live', (data) => {
      if (data.id !== id || data.session !== this.session) return;
      this.answered = this.answered.then(() => this.answer(data));
    });
    listen('easel:look', (data) => {
      if (data.id === id && data.session === this.session) this.game?.sceneView?.take(data);
    });
    listen('easel:play', (data) => {
      if (data.id !== id) return;
      this.paused = data.paused;
      this.game?.setPaused(this.paused);
    });
    listen('easel:step', (data) => {
      if (data.id === id && this.paused) this.game?.step();
    });
  }

  /**
   * Call this when the game has started.
   * @param {object} game
   * @param {(isPaused: boolean) => void} game.setPaused - Called with what it is already too.
   * @param {() => void} game.step
   * @param {import('./live-view.js').LiveView} game.view
   * @param {import('./scene-view.js').SceneView | null} [game.sceneView]
   */
  start(game) {
    this.game = game;
    if (game.sceneView) game.sceneView.onReport = (picture) => this.send({ picture });
    game.setPaused(this.paused);
    this.send({}); // from now on, the editor can ask what is in it
  }

  /** @param {import('../../../shared/live-game').LiveRequest} request */
  async answer(request) {
    const { view, onChange } = this.game;
    let reply = { name: '', objects: [], orders: [], removed: [], cost: 0 };
    try {
      reply = await view.answer(request);
      if (request.edits) onChange();
    } catch (error) {
      console.error('Could not show the running game in the editor:', error);
    }
    this.send({ reply });
  }
}

/** How often to ask while the game waits, in case the word that it can start got lost. */
const WAIT_MS = 1000;

/**
 * Follows what packages show in the games. Like {@link EditorLink}, it asks for what that is now
 * whenever the editor says that it changed.
 *
 * @param {object} options
 * @param {string} options.packagesUrl - Where the server of the page tells it.
 * @param {(event: string, listener: () => void) => void} options.listen
 * @param {(state: import('../../../shared/package-play').PackagesInPlay) => void} onState
 * @returns {Promise<void>} Resolves once they are ready for the game.
 */
export function followPackages({ packagesUrl, listen }, onState) {
  let isOld = false;
  let isBusy = false;
  let timer;
  let settle;
  const settled = new Promise((resolve) => (settle = resolve));
  const read = async () => {
    isOld = true;
    if (isBusy) return;
    isBusy = true;
    clearTimeout(timer);
    let state = null;
    while (isOld) {
      isOld = false;
      try {
        const response = await fetch(packagesUrl, { cache: 'no-store' });
        state = response.ok ? await response.json() : null; // null when the window is closing
        if (state) onState(state);
      } catch (error) {
        state = null;
        console.warn('Could not ask the editor what is new:', error);
      }
    }
    isBusy = false;
    if (state && state.waiting !== null) timer = setTimeout(read, WAIT_MS);
    else settle();
  };
  listen('easel:packages', read);
  void read();
  return settled;
}

/** How often messages are sent, and how many at a time, so a game that prints a lot stays fast. */
const SEND_WAIT_MS = 200;
const MAX_SENT = 200;

/**
 * Sends what the game prints to the Console panel of the editor. Of more messages than can be sent,
 * the oldest logs are left out.
 *
 * @param {{ onMessage: (listener: (message: import('./console.js').Message) => void) => void }}
 *   gameConsole
 * @param {object} options
 * @param {string} options.id - What the server calls this game.
 * @param {(event: string, data: object) => void} options.send
 */
export function sendMessages(gameConsole, { id, send }) {
  let queue = [];
  let timer;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (queue.length > 0) send('easel:console', { id, messages: queue });
    queue = [];
  };
  gameConsole.onMessage((message) => {
    const last = queue.at(-1);
    const { type, text, source, time, frames } = message;
    const isRepeat = last && last.type === type && last.text === text && last.source === source;
    if (isRepeat && isSameStack(last.frames, frames)) {
      last.count += 1;
      last.time = time;
      return;
    }
    if (queue.length >= MAX_SENT) {
      const log = queue.findIndex((item) => item.type !== 'error' && item.type !== 'warn');
      if (log < 0) return;
      queue.splice(log, 1);
    }
    queue.push({ ...message, count: 1 });
    timer ??= setTimeout(flush, SEND_WAIT_MS);
  });
  globalThis.addEventListener?.('pagehide', flush);
}

/** Forgets the places it knows when there are more, as every text of an error is another one. */
const MAX_PLACES = 1000;
/** The address of a place in a file, in the stack of an error. */
const HAS_PLACE = /:\d+:\d+/;

/**
 * Lets the console of a game find and open the files of the project. Only the server knows which
 * line of a file a line of the running code was made from.
 *
 * @param {object} options
 * @param {string} options.id - What the server calls this game.
 * @param {(event: string, listener: (data: object) => void) => void} options.listen
 * @param {(event: string, data: object) => void} options.send
 * @returns {import('./console.js').FileLinks}
 */
export function createFileLinks({ id, listen, send }) {
  const known = new Map();
  const waiting = new Map();
  let lastRequest = 0;
  listen('easel:located', ({ request, messages }) => {
    waiting.get(request)?.(messages);
    waiting.delete(request);
  });
  listen('easel:open-failed', ({ message }) => console.error(message));
  // The interface can change without starting the game over, and has other lines then.
  listen('vite:afterUpdate', () => known.clear());
  return {
    async locate(messages) {
      const questions = messages.map(({ text, frames }) => {
        // Only a text with places in it changes, so others can share an answer.
        const question = { text: HAS_PLACE.test(text) ? text : '', frames };
        return { question, key: JSON.stringify(question) };
      });
      const answers = new Map();
      const missing = new Map();
      for (const { key, question } of questions) {
        if (known.has(key)) answers.set(key, known.get(key));
        else missing.set(key, question);
      }
      if (missing.size > 0) {
        const request = ++lastRequest;
        const located = await new Promise((resolve) => {
          waiting.set(request, resolve);
          send('easel:locate', { id, request, messages: [...missing.values()] });
        });
        if (known.size + missing.size > MAX_PLACES) known.clear();
        [...missing.keys()].forEach((key, i) => {
          answers.set(key, located[i]);
          known.set(key, located[i]);
        });
      }
      return questions.map(({ key }) => answers.get(key));
    },
    open({ path, line, column }) {
      send('easel:open', { id, path, line, column });
    },
  };
}

async function reloadAsset(app, path) {
  if (!app.assets.find(path)?.resource) return; // the game does not use it, or not yet
  const response = await fetch(projectAssets(app).urlOf(path), { cache: 'no-store' });
  if (!response.ok) throw new Error(`${path}: status ${response.status}`);
  await updateAsset(app, path, await response.json());
}

/**
 * Changes a material or post-processing profile that is loaded. Everything that is drawn with a
 * material keeps using the same one. Profiles are replaced.
 * @param {object} file - What is in the file, or would be.
 */
export async function updateAsset(app, path, file) {
  const assets = projectAssets(app);
  const asset = assets.find(path);
  if (asset.type === 'json') {
    const before = asset.resource;
    asset.resource = file;
    replaceProfile(app, before, file);
    return;
  }
  applyMaterial(asset.resource, file, await assets.loadTextures(file));
}
