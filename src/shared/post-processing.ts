import {
  EFFECTS,
  postProcessingSettings,
  problemOf,
  type EffectField,
  type PostProcessingSettings,
} from '../main/projects/template/src/easel/post-processing-settings.js';
import { isRecord } from './records';

export type { PostProcessingSettings };

/** Profiles with the post-processing effects of cameras are saved as `Name.postprocessing.json`. */
export const POST_PROCESSING_FILE_EXTENSION = 'postprocessing.json';

const FORMAT = 'easel-post-processing';
const VERSION = 1;

export type EffectName = keyof PostProcessingSettings;

/** All effects, in the order they are shown. */
export const EFFECT_NAMES = Object.keys(EFFECTS) as EffectName[];

/** Every effect is off and has its default settings. */
export const DEFAULT_POST_PROCESSING: Readonly<PostProcessingSettings> = postProcessingSettings();

/** The fields of an effect apart from `enabled`, with their limits. */
export function effectFields(effect: EffectName): [string, EffectField][] {
  return Object.entries<EffectField>(EFFECTS[effect]);
}

/** Reads the file of a profile. Throws an error for the user if something in it is wrong. */
export function parsePostProcessing(text: string): PostProcessingSettings {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`Not valid JSON: ${(error as Error).message}`, { cause: error });
  }
  if (!isRecord(data) || data['format'] !== FORMAT) {
    throw new Error(`Not an Easel post-processing profile (format is not "${FORMAT}")`);
  }
  if (data['version'] !== VERSION) {
    throw new Error(`Unsupported post-processing version ${String(data['version'])}`);
  }
  for (const effect of EFFECT_NAMES) {
    const values = data[effect];
    if (values === undefined) continue;
    if (!isRecord(values)) throw new Error(`${effect} must be an object`);
    const fields: [string, EffectField][] = [
      ['enabled', { value: false }],
      ...effectFields(effect),
    ];
    for (const [name, field] of fields) {
      const problem = values[name] === undefined ? null : problemOf(field, values[name]);
      if (problem !== null) throw new Error(`${effect}.${name} must be ${problem}`);
    }
  }
  return postProcessingSettings(data);
}

/** The contents of the file of a profile. Settings that have their default are left out. */
export function postProcessingToJson(settings: Readonly<Partial<PostProcessingSettings>>): string {
  const effects = EFFECT_NAMES.flatMap((effect) => {
    const defaults = Object.entries(DEFAULT_POST_PROCESSING[effect]);
    const values = (settings[effect] ?? {}) as Record<string, unknown>;
    const changed = defaults.flatMap(([name, fallback]) => {
      const value = values[name];
      const isDefault = value === undefined || JSON.stringify(value) === JSON.stringify(fallback);
      return isDefault ? [] : [[name, value] as const];
    });
    return changed.length > 0 ? [[effect, Object.fromEntries(changed)] as const] : [];
  });
  const data = { format: FORMAT, version: VERSION, ...Object.fromEntries(effects) };
  return `${JSON.stringify(data, null, 2)}\n`;
}

export function isPostProcessingPath(path: string): boolean {
  return path.endsWith(`.${POST_PROCESSING_FILE_EXTENSION}`);
}
