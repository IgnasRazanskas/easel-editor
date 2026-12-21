import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { assetPathOf } from '../../shared/asset-url';
import { isPackageAsset, PUBLIC_FOLDER } from '../../shared/project';
import { resolveInside } from './paths';

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.avif': 'image/avif',
  '.glb': 'model/gltf-binary',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/**
 * Answers a request of the editor for an asset.
 * @param folder The `public` folder of the open project, or null if none is open. Nothing outside
 * of it can be asked for.
 */
export async function readAsset(
  url: string,
  folder: string | null,
  packages?: ReadonlyMap<string, string>,
): Promise<Response> {
  const path = assetPathOf(url);
  const file =
    path === null || folder === null
      ? null
      : (isPackageAsset(path) && packages?.get(PUBLIC_FOLDER + path)) ||
        resolveInside(folder, path);
  // The page of the editor has another address, so the browser asks whether it may read this.
  const headers = { 'Access-Control-Allow-Origin': '*' };
  if (file === null) return new Response(null, { status: 403, headers });
  try {
    const contents = new Uint8Array(await readFile(file));
    const type = MIME_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
    return new Response(contents, { headers: { ...headers, 'Content-Type': type } });
  } catch {
    return new Response(null, { status: 404, headers });
  }
}
