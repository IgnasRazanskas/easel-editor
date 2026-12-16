import { isAbsolute, relative, resolve } from 'node:path';

/** The absolute path of something in a folder. Null if the path leads out of that folder. */
export function resolveInside(folder: string, path: string): string | null {
  const full = resolve(folder, path);
  const inside = relative(folder, full);
  return /^\.\.(?:[\\/]|$)/.test(inside) || isAbsolute(inside) ? null : full;
}
