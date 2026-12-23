export const spriteDefaults = {
  asset: null,
  animated: false,
  frame: 0,
  fps: 12,
  loop: true,
  autoplay: true,
  width: 1,
  height: 1,
  color: [1, 1, 1, 1],
  flipX: false,
  flipY: false,
};

/**
 * The index of a frame that a component gives by its index or its name. An index past the end
 * means the last frame, and a name that is gone the first one.
 */
export function frameIndex(frame, names) {
  if (typeof frame !== 'string') return Math.min(frame, names.length - 1);
  const index = names.indexOf(frame);
  if (index === -1) console.warn(`There is no sprite frame named "${frame}".`);
  return Math.max(0, index);
}

/** Use the native clip so scripts can pause, resume or start it again. */
export function spriteOptions(data, asset) {
  const { animated, frame, fps, loop, autoplay, width, height, color, flipX, flipY } = {
    ...spriteDefaults,
    ...data,
  };
  return {
    type: animated ? 'animated' : 'simple',
    spriteAsset: asset.id,
    frame: animated ? 0 : frameIndex(frame, asset.resource.frameKeys),
    color,
    opacity: color[3],
    width,
    height,
    flipX,
    flipY,
    enabled: data.enabled !== false,
    ...(animated
      ? {
          clips: [{ name: 'default', fps, loop, spriteAsset: asset.id }],
          autoPlayClip: autoplay ? 'default' : null,
        }
      : {}),
  };
}

/** Read the same frame definitions in the Sprite editor and in games. */
export function readSprite(data) {
  if (data?.format !== 'easel-sprite' || data.version !== 1) {
    throw new Error('Expected an Easel sprite (version 1).');
  }
  const { texture, pixelsPerUnit = 100, mode = 'simple', frames } = data;
  if (!isImage(texture)) {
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
    const { name, rect, pivot = [0.5, 0.5], border = [0, 0, 0, 0], source } = frame ?? {};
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
    if (source !== undefined && !isImage(source)) {
      throw new Error('The source of ' + name + ' must be an image below public.');
    }
    return { name, rect, pivot, border, ...(source && { source }) };
  });
  return { texture, pixelsPerUnit, mode, frames: result };
}

/** Whether this is the path below `public` of an image that sprites can be made of. */
function isImage(path) {
  return (
    typeof path === 'string' &&
    /\.(png|jpe?g|webp|avif)$/i.test(path) &&
    !/[\\:]/.test(path) &&
    path.split('/').every((part) => part && part !== '.' && part !== '..')
  );
}

function pixels(values) {
  return (
    Array.isArray(values) &&
    values.length === 4 &&
    values.every((v) => Number.isSafeInteger(v) && v >= 0)
  );
}
