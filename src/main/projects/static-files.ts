import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { PREFAB_FILE_EXTENSION, PUBLIC_FOLDER } from '../../shared/project';
import { asRecord, isRecord } from '../../shared/records';
import { findFormerUse } from './former-use';
import { checkGameFiles, type OutdatedFiles } from './game-files';
import { readJson } from './json-file';
import { listOf, type Question } from './package-question';
import { gameApi } from './template/easel-packages.mjs';

/** The API whose `load-scene.js` draws static objects together. Those before it ignore the field. */
const STATIC_API = 5;

/**
 * Finds out whether a build would draw static objects one by one, because the project has older files
 * of Easel than Play uses. Null if not, or if the project cannot have newer ones yet.
 * @param scenes Those in the build, relative to the project.
 */
export async function checkStaticFiles(
  root: string,
  scenes: readonly string[],
): Promise<OutdatedFiles | null> {
  if (!existsSync(join(root, 'src/easel/load-scene.js')) || gameApi(root) >= STATIC_API)
    return null;
  if (!(await hasStatic(root, scenes))) return null;
  // Newer files lack what is a package now, which the game would miss.
  if ((await findFormerUse(root)).length > 0) return null;
  return checkGameFiles(root, STATIC_API);
}

/** Scripts can add any prefab. */
async function hasStatic(root: string, scenes: readonly string[]): Promise<boolean> {
  const files = await readdir(join(root, PUBLIC_FOLDER), { recursive: true }).catch(() => []);
  const prefabs = files
    .filter((path) => path.endsWith(`.${PREFAB_FILE_EXTENSION}`))
    .map((path) => join(PUBLIC_FOLDER, path));
  return [...scenes, ...prefabs].some((path) => {
    const { objects } = asRecord(readJson(join(root, path)));
    return Array.isArray(objects) && objects.some((o) => isRecord(o) && o['static'] === true);
  });
}

/** Asks what to do about it: update the files, build without, or cancel. */
export function questionAboutStatic({ changed }: OutdatedFiles): Question {
  const parts = [
    'This game has static objects, but its files of Easel are too old to draw them together. It works ' +
      'without that, only slower than in Play.',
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
