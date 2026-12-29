import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ANIM_EVENTS_FILE } from '../../shared/anim-events';
import { FONT_SETTINGS_FILE } from '../../shared/font-settings';
import { PREFAB_FILE_EXTENSION, PUBLIC_FOLDER } from '../../shared/project';
import { asRecord, isRecord } from '../../shared/records';
import { clipsInGraph } from '../build/used-files';
import { checkGameFiles, type OutdatedFiles } from './game-files';
import { readJson } from './json-file';
import { listOf, type Question } from './package-question';
import { gameApi } from './template/easel-packages.mjs';

/** Something that objects can have. */
interface Feature {
  /** The API whose `load-scene.js` knows it. Those before it ignore it. */
  api: number;
  /** @param read The data of a file below `public`. */
  isUsedBy(object: Record<string, unknown>, read: (path: unknown) => unknown): boolean;
  /** What a build with older files is like. */
  without: string;
}

const FEATURES: readonly Feature[] = [
  {
    api: 5,
    isUsedBy: (object) => object['static'] === true,
    without:
      'This game has static objects, but its files of Easel are too old to draw them together. It ' +
      'works without that, only slower than in Play.',
  },
  {
    api: 6,
    isUsedBy: ({ components }) =>
      Array.isArray(components) &&
      components.some((c) => isRecord(c) && c['type'] === 'camera' && Boolean(c['postProcessing'])),
    without:
      'This game has a camera with post-processing, but its files of Easel are too old to show it. ' +
      'It would look different than in Play.',
  },
  {
    api: 8,
    isUsedBy: ({ components }, read) =>
      Array.isArray(components) &&
      components.some((c) => isRecord(c) && c['type'] === 'anim' && isMixed(read(c['graph']))),
    without:
      'This game has an animation graph with layers or blend trees, but its files of Easel are too ' +
      'old to play them. Its characters would move differently than in Play.',
  },
  {
    api: 8,
    isUsedBy: ({ components }, read) => {
      const withEvents = asRecord(asRecord(read(ANIM_EVENTS_FILE))['clips']);
      const played = (Array.isArray(components) ? components : [])
        .map(asRecord)
        .filter(({ type }) => type === 'anim')
        .flatMap(({ clip, graph }) => (graph ? clipsInGraph(asRecord(read(graph))) : [clip]));
      return played.some((clip) => typeof clip === 'string' && clip in withEvents);
    },
    without:
      'This game has animation clips with events, but its files of Easel are too old to tell ' +
      'scripts about them. What the scripts do then, such as playing a sound, would not happen.',
  },
  {
    api: 9,
    isUsedBy: ({ components }) =>
      Array.isArray(components) &&
      components.some((c) => isRecord(c) && c['type'] === 'screen' && c['space'] === 'overlay'),
    without:
      'This game has UI that covers the window, but its files of Easel are too old to show it there. ' +
      'It would stand in the scene like a sign.',
  },
  {
    api: 9,
    isUsedBy: ({ components }, read) =>
      Array.isArray(components) && components.some((c) => isRecord(c) && isStyledText(c, read)),
    without:
      'This game has text with an outline, a shadow, Auto Size, Letter Spacing or font settings, but its ' +
      'files of Easel are too old for that. The text would look different than in Play.',
  },
  {
    api: 9,
    isUsedBy: ({ components }) =>
      Array.isArray(components) && components.some((c) => isRecord(c) && hasShape(c)),
    without:
      'This game has UI with round corners, borders or gradients, but its files of Easel are too old to ' +
      'show them.',
  },
];

function hasShape({ type, kind, ...element }: Record<string, unknown>): boolean {
  if (type !== 'element' || kind === 'group') return false;
  if ((element['gradient'] ?? 'none') !== 'none') return true;
  const radii = element['cornerRadius'];
  const isRound = Array.isArray(radii) && radii.some((radius) => radius > 0);
  return kind !== 'text' && (isRound || Boolean(element['borderWidth']));
}

function isStyledText(
  { type, kind, font, shadowOffset, ...text }: Record<string, unknown>,
  read: (path: unknown) => unknown,
): boolean {
  if (type !== 'element' || kind !== 'text') return false;
  const hasShadow = Array.isArray(shadowOffset) && shadowOffset.some((offset) => offset !== 0);
  const others = ['shadowSoftness', 'outlineThickness', 'letterSpacing', 'autoSize'];
  if (hasShadow || others.some((key) => text[key])) return true;
  return String(font) in asRecord(asRecord(read(FONT_SETTINGS_FILE))['fonts']);
}

/** Whether an animation graph plays several clips at once. */
function isMixed(graph: unknown): boolean {
  const { layers, states } = asRecord(graph);
  return (
    (Array.isArray(layers) && layers.length > 0) ||
    (Array.isArray(states) && states.some((state) => Boolean(asRecord(state)['blend'])))
  );
}

/** Files of Easel that have to be newer for some of what the scenes have. */
export interface SceneNeeds {
  outdated: OutdatedFiles;
  /** What a build without newer files is like, in sentences for the user. */
  without: string[];
}

/**
 * Finds out whether a build would lack something of the scenes, because the project has older files
 * of Easel than Play uses. Null if not.
 * @param scenes Those in the build, relative to the project.
 */
export async function checkSceneNeeds(
  root: string,
  scenes: readonly string[],
): Promise<SceneNeeds | null> {
  if (!existsSync(join(root, 'src/easel/load-scene.js'))) return null;
  const api = gameApi(root);
  const newer = FEATURES.filter((feature) => feature.api > api);
  if (newer.length === 0) return null;
  const objects = await objectsOf(root, scenes);
  const read = (path: unknown): unknown =>
    typeof path === 'string' ? readJson(join(root, PUBLIC_FOLDER, path)) : undefined;
  const missing = newer.filter((feature) =>
    objects.some((object) => feature.isUsedBy(object, read)),
  );
  if (missing.length === 0) return null;
  return {
    outdated: checkGameFiles(root, Math.max(...missing.map((feature) => feature.api))),
    without: missing.map((feature) => feature.without),
  };
}

/** The objects of scenes and of all prefabs, since scripts can add any prefab. */
async function objectsOf(
  root: string,
  scenes: readonly string[],
): Promise<Record<string, unknown>[]> {
  const files = await readdir(join(root, PUBLIC_FOLDER), { recursive: true }).catch(() => []);
  const prefabs = files
    .filter((path) => path.endsWith(`.${PREFAB_FILE_EXTENSION}`))
    .map((path) => join(PUBLIC_FOLDER, path));
  return [...scenes, ...prefabs].flatMap((path) => {
    const { objects } = asRecord(readJson(join(root, path)));
    return Array.isArray(objects) ? objects.filter(isRecord) : [];
  });
}

/** Asks what to do about it: update the files, build without, or cancel. */
export function questionAboutNeeds({ outdated: { changed }, without }: SceneNeeds): Question {
  const parts = [
    ...without,
    'An update replaces easel-packages.mjs, .easel/refresh-prefabs.mjs and the files in src/easel/. ' +
      'Everything else stays as it is, also src/main.js and vite.config.js.',
  ];
  if (changed.length > 0) {
    parts.push(
      `Someone changed these files since Easel wrote them:\n${listOf(changed)}\n\nThey go to the trash of your computer, where you can look up the changes.`,
    );
  }
  return {
    message: 'Update the Easel files of this project?',
    detail: parts.join('\n\n'),
    buttons: [
      changed.length > 0 ? 'Replace and Build' : 'Update and Build',
      'Build Without',
      'Cancel',
    ],
  };
}
