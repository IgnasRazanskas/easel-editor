import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { ProjectInfo } from '../../shared/project';

const BYTE_ORDER_MARK = 0xfeff;

/** Something is wrong with a project folder; the message is meant for the user. */
export class ProjectError extends Error {
  override name = 'ProjectError';
}

/** Checks that a folder is a project and reads its name. Throws {@link ProjectError} if not. */
export async function readProjectInfo(folder: string): Promise<ProjectInfo> {
  const path = join(folder, 'package.json');
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw new ProjectError(
      `There is no package.json in ${folder}. Choose the folder of your Vite project.`,
    );
  }
  if (text.charCodeAt(0) === BYTE_ORDER_MARK) text = text.slice(1);
  let manifest: unknown;
  try {
    manifest = JSON.parse(text);
  } catch {
    throw new ProjectError(`${path} is not valid JSON.`);
  }
  const { name } = (manifest ?? {}) as { name?: unknown };
  const folderName = basename(folder);
  // Package names cannot have capitals or spaces, so prefer "My Game" over "my-game".
  const usesFolderName = typeof name !== 'string' || !name || name === toPackageName(folderName);
  return { path: folder, name: usesFolderName ? folderName : name };
}

/** Turns a project name into a valid npm package name: "My Game!" → "my-game". */
export function toPackageName(name: string): string {
  const words = name.toLowerCase().match(/[a-z0-9]+/g);
  return words?.join('-') ?? 'playcanvas-game';
}

/** The name of a game as a file or folder can have it on Windows. */
export function fileNameOf(name: string): string {
  const text = name
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '');
  const isReserved = /^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(text);
  return text === '' || isReserved ? 'Game' : text;
}
