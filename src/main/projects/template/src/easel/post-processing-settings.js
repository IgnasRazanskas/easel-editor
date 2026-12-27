// The editor and the game read the same effects, limits and defaults. Nothing of the engine is needed
// for that, so the editor can also check files with it.

const number = (value, min, max) => ({ value, min, max });

/** The effects of a post-processing profile and what can be set, in the order they are shown. */
export const EFFECTS = {
  bloom: {
    intensity: number(0.3, 0, 1),
    threshold: number(1, 0, 10),
    size: number(7, 1, 10),
  },
  colorGrading: {
    brightness: number(1, 0, 3),
    contrast: number(1, 0.5, 1.5),
    saturation: number(1, 0, 2),
    tint: { value: [1, 1, 1] },
  },
  vignette: {
    intensity: number(0.5, 0, 1),
    start: number(0.5, 0, 2),
    end: number(1.2, 0, 2),
    roundness: number(0.5, 0.1, 1),
    color: { value: [0, 0, 0] },
  },
  filmGrain: {
    intensity: number(0.2, 0, 1),
    size: number(1.5, 1, 8),
  },
  depthOfField: {
    focusDistance: number(10, 0, 10_000),
    focusRange: number(5, 0.01, 10_000),
    blur: number(4, 0, 10),
    nearBlur: { value: true },
    highQuality: { value: false },
  },
  ambientOcclusion: {
    intensity: number(0.5, 0, 1),
    radius: number(1, 0.1, 20),
    highQuality: { value: false },
  },
};

/** What a value has to be, as the end of a sentence. Null if it is fine. */
export function problemOf({ value: fallback, min, max }, value) {
  if (typeof fallback === 'boolean') return typeof value === 'boolean' ? null : 'true or false';
  const isIn = (n, from, to) => Number.isFinite(n) && n >= from && n <= to;
  if (Array.isArray(fallback)) {
    const isColor = Array.isArray(value) && value.length === 3 && value.every((n) => isIn(n, 0, 1));
    return isColor ? null : 'a list of 3 numbers from 0 to 1';
  }
  return isIn(value, min, max) ? null : `a number from ${min} to ${max}`;
}

/**
 * All settings of a profile. What is missing or not valid has its default, and an effect that is not
 * there is off.
 */
export function postProcessingSettings(data) {
  const settings = {};
  for (const [effect, fields] of Object.entries(EFFECTS)) {
    const from = data?.[effect] ?? {};
    settings[effect] = { enabled: from.enabled === true };
    for (const [name, field] of Object.entries(fields)) {
      const value = readValue(field, from[name]);
      settings[effect][name] = Array.isArray(value) ? [...value] : value;
    }
  }
  return settings;
}

/** Scripts change numbers a little every frame, so those that go too far stop at the limit. */
function readValue(field, value) {
  if (field.min !== undefined && Number.isFinite(value)) {
    return Math.min(field.max, Math.max(field.min, value));
  }
  return value !== undefined && problemOf(field, value) === null ? value : field.value;
}
