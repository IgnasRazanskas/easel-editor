import { isAbsolute, join, relative, resolve } from 'node:path';
import { PUBLIC_FOLDER } from '../../shared/project';

/** The absolute path of something in a folder. Null if the path leads out of that folder. */
export function resolveInside(folder: string, path: string): string | null {
  const full = resolve(folder, path);
  const inside = relative(folder, full);
  return /^\.\.(?:[\\/]|$)/.test(inside) || isAbsolute(inside) ? null : full;
}

/** How a game finds a file of the project. Null if it is not in the `public` folder. */
export function belowPublic(root: string, file: string): string | null {
  const folder = join(root, PUBLIC_FOLDER);
  const inside = resolveInside(folder, file);
  return inside && relative(folder, inside).replaceAll('\\', '/');
}
