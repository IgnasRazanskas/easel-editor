/**
 * Tells in the console when something moves that is Static in the editor. The game draws the meshes of
 * static objects where they were in their first frame, so they would seem to stay behind.
 */

/** Moving is noticed after this many frames at most, and costs nothing in those between. */
const EVERY = 30;
/** Physics and rounding can shift an entity a little. */
const TOLERANCE = 0.001;

/**
 * Call it before the scene loads.
 * @param {import('playcanvas').AppBase} app
 * @param {boolean} [inEditor] - Whether this is the game of Play in Editor, which draws them one by one.
 */
export function watchStatic(app, inEditor = false) {
  /** Where entities were when they were drawn first. Null if they were not drawn yet. */
  const places = new Map();
  let areNew = false;
  let frames = 0;

  app.on('static:change', ({ added, removed }) => {
    for (const entity of removed) places.delete(entity);
    // Those that are known can have been moved in the editor.
    for (const entity of added) places.set(entity, null);
    areNew = true;
  });

  app.on('frameend', () => {
    frames++;
    if (!areNew && frames < EVERY) return;
    const isDue = frames >= EVERY;
    if (isDue) frames = 0;
    areNew = false;
    const moved = new Set();
    for (const [entity, place] of places) {
      if (!entity.parent)
        places.delete(entity); // it was destroyed
      else if (!entity.enabled)
        places.set(entity, null); // it can be somewhere else when it is back
      else if (!place) places.set(entity, entity.getWorldTransform().data.slice());
      else if (isDue && hasMoved(entity, place)) moved.add(entity);
    }
    if (moved.size === 0) return;
    for (const entity of moved) places.delete(entity); // once is enough
    // What is in something that moved, moved with it.
    const names = [...moved].filter(({ parent }) => !moved.has(parent)).map(({ name }) => name);
    warn(names, inEditor);
  });
}

function hasMoved(entity, place) {
  const { data } = entity.getWorldTransform();
  return place.some((value, i) => Math.abs(value - data[i]) > TOLERANCE);
}

function warn([name, ...others], inEditor) {
  const rest = others.length === 1 ? '1 more object' : `${others.length} more objects`;
  const who = others.length > 0 ? `"${name}" and ${rest} are` : `"${name}" is`;
  const them = others.length > 0 ? 'they' : 'it';
  // It looks right in the editor, so this says where it does not.
  const game = inEditor ? 'This works in Play in Editor, but the finished game' : 'The game';
  console.warn(
    `${who} Static, but ${them} moved. ${game} can still draw ${others.length > 0 ? 'them' : 'it'} in the old place. ` +
      'Untick Static in the Inspector on what moves.',
  );
}
