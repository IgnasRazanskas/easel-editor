/**
 * The kind of address with which the editor reads the assets of the open project, such as
 * `easel-asset://project/textures/wood.png?v=1700000000000`. The main process answers it.
 */
export const ASSET_SCHEME = 'easel-asset';

const HOST = 'project';
const THUMBNAIL_HOST = 'package';

/**
 * The address of an asset, for the editor only: the game loads it from its own server.
 * @param path Below `public`.
 * @param version Changes when the file does, so that an old copy of it is not used.
 */
export function assetUrl(path: string, version: string | number): string {
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  return `${ASSET_SCHEME}://${HOST}/${encoded}?v=${version}`;
}

/**
 * The address of the image of a package, for the editor only. The open project does not have to
 * link the package.
 * @param version Changes when the image does.
 */
export function packageThumbnailUrl(name: string, version: number): string {
  return `${ASSET_SCHEME}://${THUMBNAIL_HOST}/${encodeURIComponent(name)}?v=${version}`;
}

/** The path of an asset below `public`, from its address. Null if it is another address. */
export function assetPathOf(url: string): string | null {
  return pathOf(HOST, url);
}

/** The name of the package that this is the image of. Null if it is another address. */
export function packageOfThumbnail(url: string): string | null {
  return pathOf(THUMBNAIL_HOST, url);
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
