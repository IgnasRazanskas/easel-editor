import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { assetPathOf } from '../../shared/asset-url';
import type { LocalPackage } from '../../shared/packages';
import { isPackageAsset, PUBLIC_FOLDER } from '../../shared/project';
import { editorAllowed } from './editor-trust';
import { describedFolder } from './online-packages';
import { bundleEditorCode } from './package-editor';
import { packageImage } from './package-info';
import { resolveInside } from './paths';

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.aac': 'audio/aac',
  '.avif': 'image/avif',
  '.css': 'text/css',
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
  '.svg': 'image/svg+xml',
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

/**
 * Answers a request of the editor for an image in a package, downloaded or not.
 * @param root The folder of the open project.
 */
export async function readPackageImage(
  root: string,
  name: string,
  image: string,
): Promise<Response> {
  const folder = describedFolder(root, name);
  return answerWith(folder === null ? null : packageImage(folder, image));
}

/**
 * Answers a request for the code with which a package extends the editor, or for a file that this
 * code uses. Only packages that the project links and the user allowed get an answer.
 * @param path Inside the package, or null for the code.
 */
export async function readEditorFile(
  { name, path }: { name: string; path: string | null },
  packages: readonly LocalPackage[],
): Promise<Response> {
  const found = packages.find((item) => item.name === name && item.available && item.editor);
  if (!found?.folder) return answerWith(null);
  const folder = realpathSync(found.folder);
  if (!editorAllowed(found, folder)) return answerWith(null);
  if (path !== null) return answerWith(fileInside(folder, path));
  let code;
  try {
    code = await bundleEditorCode(folder);
  } catch (error) {
    // The editor cannot see why a module did not load, but it can see what one throws.
    code = `throw new Error(${JSON.stringify((error as Error).message)});`;
  }
  return new Response(code, { headers: { ...HEADERS, 'Content-Type': 'text/javascript' } });
}

/** The path of a file in a folder. Null if it is elsewhere, also through a link. */
function fileInside(folder: string, path: string): string | null {
  const named = resolveInside(folder, path);
  try {
    const file = named === null ? null : realpathSync(named);
    return file === null || resolveInside(folder, file) === null ? null : file;
  } catch {
    return named; // there is no such file, which reading it tells
  }
}

/** The page of the editor has another address, so the browser asks whether it may read this. */
const HEADERS = { 'Access-Control-Allow-Origin': '*' };

async function answerWith(file: string | null, range?: string | null): Promise<Response> {
  const headers = HEADERS;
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
