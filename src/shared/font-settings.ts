import { asRecord, moveKeys, pruneKeys, sortKeys } from './records';

/** Where the settings of fonts are kept, as a path below `public` so the game can load it. */
export const FONT_SETTINGS_FILE = 'font-settings.json';

const FONT_SETTINGS_FORMAT = 'easel-font-settings';
const FONT_SETTINGS_VERSION = 1;

/** What all texts with a font have in common. */
export interface FontSettings {
  /** What is added between letters, as a part of the font size. */
  letterSpacing: number;
  /** The Line Height of texts is multiplied with it. */
  lineSpacing: number;
  /** How much higher the letters are, as a part of the font size. */
  verticalOffset: number;
  /** From -1 for thin letters to 1 for thick ones. */
  weight: number;
  /** Whether pairs such as "AV" are closer together, as the font says. */
  kerning: boolean;
  /** Fonts for the letters that this one does not have, as paths below `public`. */
  fallbacks: string[];
}

export const DEFAULT_FONT_SETTINGS: Readonly<FontSettings> = {
  letterSpacing: 0,
  lineSpacing: 1,
  verticalOffset: 0,
  weight: 0,
  kerning: true,
  fallbacks: [],
};

export const FONT_SETTING_RANGES = {
  letterSpacing: { min: -0.5, max: 2, step: 0.01 },
  lineSpacing: { min: 0.1, max: 5, step: 0.05 },
  verticalOffset: { min: -1, max: 1, step: 0.01 },
  weight: { min: -1, max: 1, step: 0.05 },
} as const;

/** True for the fonts that text Elements can have. */
export function isFontPath(path: string): boolean {
  return /\.ttf$/i.test(path);
}

/** What differs from the defaults, by the path of the font below `public`. */
export type FontSettingsByPath = Record<string, Partial<FontSettings>>;

/** All settings of a font. */
export function fontSettingsOf(settings: Readonly<FontSettingsByPath>, path: string): FontSettings {
  return { ...DEFAULT_FONT_SETTINGS, ...settings[path] };
}

/** Changes the settings of some fonts. What ends up as the default is left out. */
export function updateFontSettings(
  settings: Readonly<FontSettingsByPath>,
  paths: readonly string[],
  change: Partial<FontSettings>,
): FontSettingsByPath {
  const changed = paths.map((path) => [path, { ...settings[path], ...change }] as const);
  return cleanAll({ ...settings, ...Object.fromEntries(changed) });
}

/** Reads the file. What is not valid is left out, so a mistake in it does not break the project. */
export function parseFontSettings(text: string): FontSettingsByPath {
  try {
    return cleanAll(asRecord(asRecord(JSON.parse(text))['fonts']));
  } catch {
    return {};
  }
}

/** The contents of the file, with the paths sorted so that changes are small. */
export function fontSettingsToJson(settings: Readonly<FontSettingsByPath>): string {
  const data = {
    format: FONT_SETTINGS_FORMAT,
    version: FONT_SETTINGS_VERSION,
    fonts: sortKeys(settings),
  };
  return `${JSON.stringify(data, null, 2)}\n`;
}

/** Follows files that were moved, by their old path: the fonts, and those that they fall back to. */
export function moveFontSettings(
  settings: Readonly<FontSettingsByPath>,
  moves: ReadonlyMap<string, string>,
): FontSettingsByPath {
  return mapFallbacks(moveKeys(settings, moves), (paths) =>
    paths.map((path) => moves.get(path) ?? path),
  );
}

/** Leaves out the settings of fonts that are gone, and these fonts from those of others. */
export function pruneFontSettings(
  settings: Readonly<FontSettingsByPath>,
  exists: (path: string) => boolean,
): FontSettingsByPath {
  return cleanAll(mapFallbacks(pruneKeys(settings, exists), (paths) => paths.filter(exists)));
}

function mapFallbacks(
  settings: Readonly<FontSettingsByPath>,
  change: (paths: string[]) => string[],
): FontSettingsByPath {
  return Object.fromEntries(
    Object.entries(settings).map(([path, font]) => [
      path,
      font.fallbacks ? { ...font, fallbacks: change(font.fallbacks) } : font,
    ]),
  );
}

function cleanAll(settings: Readonly<Record<string, unknown>>): FontSettingsByPath {
  const fonts = Object.entries(settings).map(([path, font]) => [path, clean(font, path)] as const);
  return Object.fromEntries(fonts.filter(([, font]) => Object.keys(font).length > 0));
}

/** The valid settings that differ from the defaults, always in the same order. */
function clean(font: unknown, path: string): Partial<FontSettings> {
  const { kerning, fallbacks, ...raw } = asRecord(font);
  const result: Partial<FontSettings> = {};
  for (const key of ['letterSpacing', 'lineSpacing', 'verticalOffset', 'weight'] as const) {
    const { min, max } = FONT_SETTING_RANGES[key];
    const value = raw[key];
    if (typeof value !== 'number' || !(value >= min && value <= max)) continue;
    if (value !== DEFAULT_FONT_SETTINGS[key]) result[key] = value;
  }
  if (kerning === false) result.kerning = false;
  const others = (Array.isArray(fallbacks) ? fallbacks : []).filter(
    (other): other is string => typeof other === 'string' && isFontPath(other) && other !== path,
  );
  if (others.length > 0) result.fallbacks = [...new Set(others)];
  return result;
}
