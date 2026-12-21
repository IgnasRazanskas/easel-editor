/** Read the same frame definitions in the Sprite editor and in games. */
export function readSprite(data) {
  if (data?.format !== 'easel-sprite' || data.version !== 1) {
    throw new Error('Expected an Easel sprite (version 1).');
  }
  const { texture, pixelsPerUnit = 100, mode = 'simple', frames } = data;
  if (
    typeof texture !== 'string' ||
    !/\.(png|jpe?g|webp|avif)$/i.test(texture) ||
    /[\\:]/.test(texture) ||
    texture.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    throw new Error('Choose a PNG, JPEG, WebP or AVIF texture below public.');
  }
  if (!Number.isFinite(pixelsPerUnit) || pixelsPerUnit <= 0) {
    throw new Error('Pixels per unit must be positive.');
  }
  if (!['simple', 'sliced', 'tiled'].includes(mode)) throw new Error('Unknown sprite mode.');
  if (!Array.isArray(frames) || !frames.length)
    throw new Error('A sprite needs at least one frame.');
  const names = new Set();
  const result = frames.map((frame, index) => {
    const { name, rect, pivot = [0.5, 0.5], border = [0, 0, 0, 0] } = frame ?? {};
    if (typeof name !== 'string' || !name.trim() || names.has(name)) {
      throw new Error('Give frame ' + index + ' a unique name.');
    }
    names.add(name);
    if (!pixels(rect) || !rect[2] || !rect[3]) throw new Error('Invalid rectangle for ' + name);
    if (
      !Array.isArray(pivot) ||
      pivot.length !== 2 ||
      !pivot.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)
    ) {
      throw new Error('Pivot coordinates must be between 0 and 1.');
    }
    if (!pixels(border) || border[0] + border[2] >= rect[2] || border[1] + border[3] >= rect[3]) {
      throw new Error('Borders must leave at least one center pixel in ' + name);
    }
    return { name, rect, pivot, border };
  });
  return { texture, pixelsPerUnit, mode, frames: result };
}

function pixels(values) {
  return (
    Array.isArray(values) &&
    values.length === 4 &&
    values.every((v) => Number.isSafeInteger(v) && v >= 0)
  );
}
