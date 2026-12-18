import { isRecord } from './records';

/** Materials are saved as `Name.material.json`. */
export const MATERIAL_FILE_EXTENSION = 'material.json';

const MATERIAL_FORMAT = 'easel-material';
const MATERIAL_VERSION = 1;

export const BLEND_MODES = ['opaque', 'alpha', 'additive', 'multiply'] as const;
export const MAP_CHANNELS = ['r', 'g', 'b', 'a'] as const;

/** The fields that hold an image. */
export const MATERIAL_MAPS = [
  'colorMap',
  'opacityMap',
  'normalMap',
  'metalnessMap',
  'glossMap',
  'occlusionMap',
  'emissiveMap',
] as const;

export type BlendMode = (typeof BLEND_MODES)[number];
export type MapChannel = (typeof MAP_CHANNELS)[number];
export type MaterialMap = (typeof MATERIAL_MAPS)[number];

/** How the surface of a mesh looks. Images are paths below `public`, or null for none. */
export interface MaterialData {
  /** As seen in a color picker (sRGB), each part from 0 to 1. The color map is multiplied by it. */
  color: [number, number, number];
  colorMap: string | null;
  /** 0 to 1. Only seen if {@link blend} is not `opaque`, or with an {@link alphaTest}. */
  opacity: number;
  opacityMap: string | null;
  opacityChannel: MapChannel;
  normalMap: string | null;
  /** How strong the bumps of the normal map are. 1 is as they are in the image. */
  normalStrength: number;
  /** 0 for anything that is not metal, 1 for metal. */
  metalness: number;
  metalnessMap: string | null;
  metalnessChannel: MapChannel;
  /** 0 for rough, 1 for a mirror. */
  gloss: number;
  glossMap: string | null;
  glossChannel: MapChannel;
  /** True if the gloss and its map are a roughness, where 0 is the mirror, as in glTF. */
  glossInvert: boolean;
  /** Darkens creases that light does not reach well. */
  occlusionMap: string | null;
  occlusionChannel: MapChannel;
  /** The light it gives off, as a color picker shows it. */
  emissive: [number, number, number];
  emissiveMap: string | null;
  emissiveIntensity: number;
  blend: BlendMode;
  /** Pixels with a lower opacity are not drawn at all. 0 draws all of them. */
  alphaTest: number;
  /** Whether the back of each triangle is drawn too. */
  twoSided: boolean;
  /** Shows the color as it is, without light. */
  unlit: boolean;
  /** How often all images repeat, and where they start. */
  tiling: [number, number];
  offset: [number, number];
  /** The images that use the second set of texture coordinates of the mesh. */
  secondUv: MaterialMap[];
}

export const DEFAULT_MATERIAL: Readonly<MaterialData> = {
  color: [1, 1, 1],
  colorMap: null,
  opacity: 1,
  opacityMap: null,
  opacityChannel: 'a',
  normalMap: null,
  normalStrength: 1,
  metalness: 0,
  metalnessMap: null,
  metalnessChannel: 'r',
  gloss: 0.5,
  glossMap: null,
  glossChannel: 'r',
  glossInvert: false,
  occlusionMap: null,
  occlusionChannel: 'r',
  emissive: [0, 0, 0],
  emissiveMap: null,
  emissiveIntensity: 1,
  blend: 'opaque',
  alphaTest: 0,
  twoSided: false,
  unlit: false,
  tiling: [1, 1],
  offset: [0, 0],
  secondUv: [],
};

/** Says what a value has to be, or null if it is fine. */
type Check = (value: unknown) => string | null;

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const numbers =
  (count: number, min: number, max: number): Check =>
  (value) => {
    const isFine =
      Array.isArray(value) &&
      value.length === count &&
      value.every((n) => isNumber(n) && n >= min && n <= max);
    const range = Number.isFinite(max) ? ` from ${min} to ${max}` : '';
    return isFine ? null : `a list of ${count} numbers${range}`;
  };

const number =
  (min: number, max: number): Check =>
  (value) => {
    if (isNumber(value) && value >= min && value <= max) return null;
    return Number.isFinite(max) ? `a number from ${min} to ${max}` : `a number of at least ${min}`;
  };

const image: Check = (value) =>
  value === null || (typeof value === 'string' && value !== '')
    ? null
    : 'the path of an image below public, or null';

const boolean: Check = (value) => (typeof value === 'boolean' ? null : 'true or false');

const oneOf =
  (options: readonly string[]): Check =>
  (value) =>
    typeof value === 'string' && options.includes(value) ? null : `one of ${options.join(', ')}`;

const listOf =
  (options: readonly string[]): Check =>
  (value) =>
    Array.isArray(value) && value.every((item) => oneOf(options)(item) === null)
      ? null
      : `a list of ${options.join(', ')}`;

const CHECKS: Record<keyof MaterialData, Check> = {
  color: numbers(3, 0, 1),
  colorMap: image,
  opacity: number(0, 1),
  opacityMap: image,
  opacityChannel: oneOf(MAP_CHANNELS),
  normalMap: image,
  normalStrength: number(0, Infinity),
  metalness: number(0, 1),
  metalnessMap: image,
  metalnessChannel: oneOf(MAP_CHANNELS),
  gloss: number(0, 1),
  glossMap: image,
  glossChannel: oneOf(MAP_CHANNELS),
  glossInvert: boolean,
  occlusionMap: image,
  occlusionChannel: oneOf(MAP_CHANNELS),
  emissive: numbers(3, 0, 1),
  emissiveMap: image,
  emissiveIntensity: number(0, Infinity),
  blend: oneOf(BLEND_MODES),
  alphaTest: number(0, 1),
  twoSided: boolean,
  unlit: boolean,
  tiling: numbers(2, -Infinity, Infinity),
  offset: numbers(2, -Infinity, Infinity),
  secondUv: listOf(MATERIAL_MAPS),
};

const FIELDS = Object.keys(CHECKS) as (keyof MaterialData)[];

/** Reads a material file. Throws an error for the user if something in it is wrong. */
export function parseMaterial(text: string): MaterialData {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`Not valid JSON: ${(error as Error).message}`, { cause: error });
  }
  if (!isRecord(data) || data['format'] !== MATERIAL_FORMAT) {
    throw new Error(`Not an Easel material (format is not "${MATERIAL_FORMAT}")`);
  }
  if (data['version'] !== MATERIAL_VERSION) {
    throw new Error(`Unsupported material version ${String(data['version'])}`);
  }
  const result: Record<string, unknown> = { ...DEFAULT_MATERIAL };
  for (const field of FIELDS) {
    if (data[field] === undefined) continue;
    const expected = CHECKS[field](data[field]);
    if (expected) throw new Error(`${field} must be ${expected}`);
    result[field] = data[field];
  }
  return result as unknown as MaterialData;
}

/** The contents of a material file. Fields that have their default are left out. */
export function materialToJson(material: Readonly<Partial<MaterialData>>): string {
  const changed = FIELDS.filter(
    (field) =>
      material[field] !== undefined &&
      JSON.stringify(material[field]) !== JSON.stringify(DEFAULT_MATERIAL[field]),
  );
  const data = {
    format: MATERIAL_FORMAT,
    version: MATERIAL_VERSION,
    ...Object.fromEntries(changed.map((field) => [field, material[field]])),
  };
  return `${JSON.stringify(data, null, 2)}\n`;
}

export function isMaterialPath(path: string): boolean {
  return path.endsWith(`.${MATERIAL_FILE_EXTENSION}`);
}

/** `models/Robot/Metal.material.json` → `Metal`. */
export function materialName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1, -(MATERIAL_FILE_EXTENSION.length + 1));
}
