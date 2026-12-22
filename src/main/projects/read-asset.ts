import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { assetPathOf } from '../../shared/asset-url';
import { isPackageAsset, PUBLIC_FOLDER } from '../../shared/project';
import { packageThumbnail } from './package-info';
import { resolveInside } from './paths';
import { readRegistry } from './template/easel-packages.mjs';

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.aac': 'audio/aac',
  '.avif': 'image/avif',
  '.flac': 'audio/flac',
  '.glb': 'model/gltf-binary',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.png': 'image/png',
  '.wav': 'audio/wav',
  '.webp': 'image/webp',
};

/**
 * Answers a request of the editor for an asset.
 * @param folder The `public` folder of the open project, or null if none is open. Nothing outside
 * of it can be asked for.
 * @param range The `Range` header of the request. Audio players need it to seek.
 */
export async function readAsset(
  url: string,
  folder: string | null,
  packages?: ReadonlyMap<string, string>,
  range?: string | null,
): Promise<Response> {
  const path = assetPathOf(url);
  const file =
    path === null || folder === null
      ? null
      : (isPackageAsset(path) && packages?.get(PUBLIC_FOLDER + path)) ||
        resolveInside(folder, path);
  return answerWith(file, range);
}

/** Answers a request of the editor for the image of a package on this computer. */
export async function readThumbnail(name: string): Promise<Response> {
  let folder: string | undefined;
  try {
    const { packages } = readRegistry();
    if (Object.hasOwn(packages, name)) folder = packages[name];
  } catch {
    // The Package Manager says what is wrong with the list.
  }
  return answerWith(folder === undefined ? null : packageThumbnail(folder));
}

async function answerWith(file: string | null, range?: string | null): Promise<Response> {
  // The page of the editor has another address, so the browser asks whether it may read this.
  const headers = { 'Access-Control-Allow-Origin': '*' };
  if (file === null) return new Response(null, { status: 403, headers });
  try {
    const contents = new Uint8Array(await readFile(file));
    const type = MIME_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
    const full = { ...headers, 'Accept-Ranges': 'bytes', 'Content-Type': type };
    return range ? partOf(contents, range, full) : new Response(contents, { headers: full });
  } catch {
    return new Response(null, { status: 404, headers });
  }
}

/** Answers a request for one stretch of bytes. Other forms of the header get the whole file. */
function partOf(
  contents: Uint8Array<ArrayBuffer>,
  range: string,
  headers: Record<string, string>,
): Response {
  const [, from = '', to = ''] = /^bytes=(\d*)-(\d*)$/.exec(range.trim()) ?? [];
  if (!from && !to) return new Response(contents, { headers });
  const size = contents.length;
  // Without a start, the number is how many bytes of the end are wanted.
  const start = from ? Number(from) : Math.max(0, size - Number(to));
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  if (start > end) {
    const unmet = { ...headers, 'Content-Range': `bytes */${size}` };
    return new Response(null, { status: 416, headers: unmet });
  }
  const part = contents.subarray(start, end + 1);
  return new Response(part, {
    status: 206,
    headers: {
      ...headers,
      'Content-Length': String(part.length),
      'Content-Range': `bytes ${start}-${end}/${size}`,
    },
  });
}
