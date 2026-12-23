/*
 * How objects look in the editor only. It is saved with them in scenes and prefabs, for everyone who
 * works on the project, but the game never gets it.
 */

import { asRecord, isRecord } from './records';

/** The preset colors, light enough for dark text on them. */
export const LOOK_COLORS = {
  red: '#e5605a',
  orange: '#e58a45',
  yellow: '#dcb740',
  green: '#5fb562',
  teal: '#3fb0ab',
  blue: '#5b9df0',
  purple: '#a37ce6',
  gray: '#969ca6',
} as const;

export type LookColor = keyof typeof LOOK_COLORS;

export const LOOK_COLOR_NAMES = Object.keys(LOOK_COLORS) as LookColor[];

/** What can mark an object in the scene view. `label` shows the name of the object. */
export const SCENE_ICONS = [
  'label',
  'circle',
  'diamond',
  'star',
  'heart',
  'flag',
  'pin',
  'target',
  'person',
  'door',
  'key',
  'shield',
  'sparkle',
  'warning',
  'question',
  'info',
] as const;

export type SceneIconName = (typeof SCENE_ICONS)[number];

/** Marks an object in the scene view, wherever it is. */
export interface SceneIcon {
  readonly icon: SceneIconName;
  readonly color: LookColor;
}

/** The keys of saved objects that only the editor looks at. */
const LOOK_KEYS = ['sceneIcon', 'hierarchyColor'];

export function isLookColor(value: unknown): value is LookColor {
  return typeof value === 'string' && Object.hasOwn(LOOK_COLORS, value);
}

/** Reads a saved color. Null if there is none, or none that is known. */
export function parseLookColor(value: unknown): LookColor | null {
  return isLookColor(value) ? value : null;
}

/** Reads a saved icon. Null if there is none, or none that is known: a look is no reason to fail. */
export function parseSceneIcon(value: unknown): SceneIcon | null {
  const { icon, color } = asRecord(value);
  const name = SCENE_ICONS.find((known) => known === icon);
  return name && isLookColor(color) ? { icon: name, color } : null;
}

export function sameSceneIcon(a: SceneIcon | null, b: SceneIcon | null): boolean {
  return a?.icon === b?.icon && a?.color === b?.color;
}

/**
 * The contents of a scene or prefab file as the game gets them, without the looks of its objects.
 * The text stays the same if there are none, or if it is not such a file.
 */
export function withoutLooks(text: string): string {
  // Most have none, and Play asks this many times a second while something is dragged.
  if (!LOOK_KEYS.some((key) => text.includes(`"${key}"`))) return text;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return text;
  }
  if (!isRecord(data) || !Array.isArray(data['objects'])) return text;
  const objects = data['objects'].map((object: unknown) => {
    if (!isRecord(object)) return object;
    const kept = Object.entries(object).filter(([key]) => !LOOK_KEYS.includes(key));
    const { prefab } = object;
    if (!isRecord(prefab) || !Array.isArray(prefab['overrides'])) return Object.fromEntries(kept);
    const overrides = prefab['overrides'].filter((key) => !LOOK_KEYS.includes(key as string));
    return { ...Object.fromEntries(kept), prefab: { ...prefab, overrides } };
  });
  return `${JSON.stringify({ ...data, objects }, null, 2)}\n`;
}
