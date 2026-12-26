// The app icon of a project: the image that its game settings name. Needs nothing of Electron,
// which decodes the image: callers pass what `nativeImage` read.
import { join } from 'node:path';
import { GAME_SETTINGS_PATH, gameSettings } from '../../shared/game-settings';
import { PUBLIC_FOLDER } from '../../shared/project';
import { readJson } from './json-file';
import { resolveInside } from './paths';

/** What this needs of an Electron `NativeImage`. */
export interface IconImage {
  isEmpty(): boolean;
  getSize(): { width: number; height: number };
  crop(area: { x: number; y: number; width: number; height: number }): IconImage;
  resize(size: { width: number; height: number; quality: 'best' }): IconImage;
  toPNG(): Uint8Array;
}

const FAVICON_SIZES = [16, 32, 48];
/** Those that Windows shows programs with, from a list of files to large tiles. */
export const PROGRAM_SIZES = [16, 24, 32, 48, 64, 256];
/** Twice the size of the tile in the list of projects, for dense screens. */
const TILE_SIZE = 76;

/** The file of the app icon of a project, or null if its settings name none. */
export function appIconFile(root: string): string | null {
  let icon;
  try {
    icon = gameSettings(readJson(join(root, GAME_SETTINGS_PATH))).icon;
  } catch {
    return null; // no settings that can be read
  }
  return icon ? resolveInside(join(root, PUBLIC_FOLDER), icon) : null;
}

/** A square PNG of the middle of an image. */
function square(image: IconImage, size: number): Uint8Array {
  const { width, height } = image.getSize();
  const side = Math.min(width, height);
  const x = Math.floor((width - side) / 2);
  const y = Math.floor((height - side) / 2);
  const middle = width === height ? image : image.crop({ x, y, width: side, height: side });
  return middle.resize({ width: size, height: size, quality: 'best' }).toPNG();
}

/** The address of the icon as the list of projects shows it. */
export function tileIcon(image: IconImage): string | undefined {
  if (image.isEmpty()) return undefined;
  return `data:image/png;base64,${Buffer.from(square(image, TILE_SIZE)).toString('base64')}`;
}

/**
 * The contents of an `.ico` file, with a PNG for each size.
 * @param sizes By default those that browsers ask for.
 */
export function favicon(image: IconImage, sizes: readonly number[] = FAVICON_SIZES): Uint8Array {
  const images = sizes.map((size) => ({ size, png: square(image, size) }));
  // A header of 6 bytes, 16 bytes about each image, and then the images.
  let offset = 6 + 16 * images.length;
  const header = Buffer.alloc(offset);
  header.writeUInt16LE(1, 2); // an icon
  header.writeUInt16LE(images.length, 4);
  images.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    // 256 does not fit into a byte, and is written as 0.
    header.writeUInt8(size % 256, at);
    header.writeUInt8(size % 256, at + 1);
    header.writeUInt16LE(1, at + 4); // planes
    header.writeUInt16LE(32, at + 6); // bits per pixel
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}
