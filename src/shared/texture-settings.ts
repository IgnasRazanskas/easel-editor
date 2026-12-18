import { asRecord, moveKeys, pruneKeys, sortKeys } from './records';

/** Where the settings of images are kept, as a path below `public` so the game can load it. */
export const TEXTURE_SETTINGS_FILE = 'texture-settings.json';

const TEXTURE_SETTINGS_FORMAT = 'easel-texture-settings';
const TEXTURE_SETTINGS_VERSION = 1;

export const TEXTURE_FILTERS = ['nearest', 'bilinear', 'trilinear'] as const;
export const TEXTURE_WRAPS = ['repeat', 'clamp', 'mirror'] as const;
export const ANISOTROPY_LEVELS = [1, 2, 4, 8, 16] as const;

export type TextureFilter = (typeof TEXTURE_FILTERS)[number];
export type TextureWrap = (typeof TEXTURE_WRAPS)[number];

/** How an image is turned into a texture. */
export interface TextureSettings {
  /**
   * How the pixels are read between their centres: `nearest` keeps them sharp, `bilinear` blends
   * them, and `trilinear` blends the mipmaps too.
   */
  filter: TextureFilter;
  /** What is beyond the left and right edge, and beyond the top and bottom. */
  wrapU: TextureWrap;
  wrapV: TextureWrap;
  /** Whether there are smaller copies for when it is drawn small, so that it does not flicker. */
  mipmaps: boolean;
  /** 1 to 16. Higher keeps surfaces seen at a flat angle sharper. */
  anisotropy: number;
  /**
   * True for colors, false for data such as a normal or metalness map. `auto` looks at which maps
   * of materials the image is used for.
   */
  srgb: boolean | 'auto';
}

export const DEFAULT_TEXTURE_SETTINGS: Readonly<TextureSettings> = {
  filter: 'trilinear',
  wrapU: 'repeat',
  wrapV: 'repeat',
  mipmaps: true,
  anisotropy: 1,
  srgb: 'auto',
};

/** True for the images that the engine can make a texture of. */
export function isImagePath(path: string): boolean {
  return /\.(?:avif|basis|dds|hdr|jpe?g|ktx2?|png|webp)$/i.test(path);
}

/** What differs from the defaults, by the path of the image below `public`. */
export type TextureSettingsByPath = Record<string, Partial<TextureSettings>>;

/** All settings of an image. */
export function textureSettingsOf(
  settings: Readonly<TextureSettingsByPath> | undefined,
  path: string,
): TextureSettings {
  return { ...DEFAULT_TEXTURE_SETTINGS, ...settings?.[path] };
}

/** Changes the settings of some images. What ends up as the default is left out. */
export function updateTextureSettings(
  settings: Readonly<TextureSettingsByPath>,
  paths: readonly string[],
  change: Partial<TextureSettings>,
): TextureSettingsByPath {
  const result: TextureSettingsByPath = { ...settings };
  for (const path of paths) {
    const next = clean({ ...result[path], ...change });
    if (Object.keys(next).length > 0) result[path] = next;
    else delete result[path];
  }
  return result;
}

/** Reads the file. What is not valid is left out, so a mistake in it does not break the project. */
export function parseTextureSettings(text: string): TextureSettingsByPath {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return {};
  }
  const result: TextureSettingsByPath = {};
  for (const [path, value] of Object.entries(asRecord(asRecord(data)['textures']))) {
    const settings = clean(asRecord(value));
    if (Object.keys(settings).length > 0) result[path] = settings;
  }
  return result;
}

/** The contents of the file, with the paths sorted so that changes are small. */
export function textureSettingsToJson(settings: Readonly<TextureSettingsByPath>): string {
  const data = {
    format: TEXTURE_SETTINGS_FORMAT,
    version: TEXTURE_SETTINGS_VERSION,
    textures: sortKeys(settings),
  };
  return `${JSON.stringify(data, null, 2)}\n`;
}

export const moveTextureSettings = moveKeys<Partial<TextureSettings>>;
export const pruneTextureSettings = pruneKeys<Partial<TextureSettings>>;

/** The valid settings that differ from the defaults, always in the same order. */
function clean(value: Readonly<Record<string, unknown>> | Partial<TextureSettings>) {
  const raw = value as Record<string, unknown>;
  const valid: Record<string, boolean> = {
    filter: isOneOf(TEXTURE_FILTERS, raw['filter']),
    wrapU: isOneOf(TEXTURE_WRAPS, raw['wrapU']),
    wrapV: isOneOf(TEXTURE_WRAPS, raw['wrapV']),
    mipmaps: typeof raw['mipmaps'] === 'boolean',
    anisotropy: isAnisotropy(raw['anisotropy']),
    srgb: typeof raw['srgb'] === 'boolean' || raw['srgb'] === 'auto',
  };
  const defaults = DEFAULT_TEXTURE_SETTINGS as unknown as Record<string, unknown>;
  const kept = Object.keys(valid).filter((key) => valid[key] && raw[key] !== defaults[key]);
  return Object.fromEntries(kept.map((key) => [key, raw[key]])) as Partial<TextureSettings>;
}

function isOneOf(options: readonly string[], value: unknown): boolean {
  return typeof value === 'string' && options.includes(value);
}

function isAnisotropy(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 16;
}
