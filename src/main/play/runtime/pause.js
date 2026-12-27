/** Apps whose sound was on when they were paused. */
const silenced = new WeakSet();

/**
 * Holds a game while its scene is edited. Scripts, physics, animations, particles and sounds stop,
 * but it is still drawn, so changes can be seen. The time scale of the app would not be enough:
 * scripts still run with it, and it belongs to the game.
 * @param {import('playcanvas').AppBase} app
 * @param {boolean} isPaused
 */
export function setPaused(app, isPaused) {
  const isPausedNow = Object.hasOwn(app, 'update');
  if (isPaused === isPausedNow) return;
  const sound = app.systems.sound?.manager;
  if (!isPaused) {
    delete app.update; // the one of the engine is back
    if (silenced.delete(app)) sound?.resume();
    return;
  }
  // What the engine does for each frame, without telling anything that belongs to the game.
  app.update = (dt) => {
    app.frame++;
    app.graphicsDevice.update();
    // Edited UI finds its place. This is all it does after an update.
    app.systems.layoutgroup?._onPostUpdate();
    // Keys that were pressed in the meantime do not count when the game goes on.
    app.inputUpdate(dt);
  };
  if (sound && !sound.suspended) {
    sound.suspend();
    silenced.add(app);
  }
}

/** How long a single frame takes for the game, in seconds. */
const FRAME = 1 / 60;

/**
 * Runs one frame of a game that is paused. Sounds stay off.
 * @param {import('playcanvas').AppBase} app
 */
export function stepFrame(app) {
  if (!Object.hasOwn(app, 'update')) return;
  const { update } = app;
  delete app.update;
  try {
    app.update(FRAME * app.timeScale);
  } finally {
    app.update = update;
  }
}
