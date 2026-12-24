import type { PackageImage } from './packages';

/**
 * The kind of address with which the editor reads the assets of the open project, such as
 * `easel-asset://project/textures/wood.png?v=1700000000000`. The main process answers it.
 */
export const ASSET_SCHEME = 'easel-asset';

const HOST = 'project';
const PACKAGE_HOST = 'package';

/**
 * The address of an asset, for the editor only: the game loads it from its own server.
 * @param path Below `public`.
 * @param version Changes when the file does, so that an old copy of it is not used.
 */
export function assetUrl(path: string, version: string | number): string {
  return `${ASSET_SCHEME}://${HOST}/${encodePath(path)}?v=${version}`;
}

/**
 * The address of an image that a package shows of itself, for the editor only. The open project
 * does not have to link the package.
 */
export function packageImageUrl(name: string, { image, modified }: PackageImage): string {
  const path = `${encodeURIComponent(name)}/${encodePath(image)}`;
  return `${ASSET_SCHEME}://${PACKAGE_HOST}/${path}?v=${modified}`;
}

/** The path of an asset below `public`, from its address. Null if it is another address. */
export function assetPathOf(url: string): string | null {
  return pathOf(HOST, url);
}

/** The package of an image, and its path in there. Null if it is another address. */
export function packageImageOf(url: string): { name: string; image: string } | null {
  const path = pathOf(PACKAGE_HOST, url);
  const slash = path?.indexOf('/') ?? -1;
  if (path === null || slash < 0) return null;
  return { name: path.slice(0, slash), image: path.slice(slash + 1) };
}

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

function pathOf(host: string, url: string): string | null {
  const start = `${ASSET_SCHEME}://${host}/`;
  if (!url.startsWith(start)) return null;
  const [path = ''] = url.slice(start.length).split(/[?#]/);
  try {
    return decodeURIComponent(path);
  } catch {
    return null; // a stray percent sign
  }
}
