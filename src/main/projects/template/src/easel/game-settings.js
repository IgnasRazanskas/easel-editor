/** Shared by the editor and game so old projects and incomplete files get the same defaults. */
export function gameSettings(file) {
  const size = (n, fallback) => (Number.isInteger(n) && n >= 1 && n <= 16384 ? n : fallback);
  const input = file?.input;
  return {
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
    input: {
      keyboard: input?.keyboard !== false,
      mouse: input?.mouse !== false,
      touch: input?.touch !== false,
      gamepads: input?.gamepads !== false,
      elementInput: input?.elementInput !== false,
    },
  };
}
