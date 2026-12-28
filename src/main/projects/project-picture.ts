import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPrivateFolder, privateFolder } from '../claude/private-folder';

/** The folder in `.easel` that has the picture. */
const PICTURE_FOLDER = 'picture';
const PICTURE_FILE = 'scene.jpg';
/** Far more than a picture of this size needs, in bytes. */
const MAX_LENGTH = 512 * 1024;

/** Whether this can be a picture for {@link writePicture}: a JPEG that is not too large. */
export function isPicture(value: unknown): value is Uint8Array {
  return (
    value instanceof Uint8Array &&
    value.length <= MAX_LENGTH &&
    value[0] === 0xff &&
    value[1] === 0xd8 &&
    value[2] === 0xff
  );
}

/** Keeps the picture of a project for the list of projects. Throws if it cannot be written. */
export function writePicture(root: string, picture: Uint8Array): void {
  createPrivateFolder(root, PICTURE_FOLDER);
  const file = join(privateFolder(root, PICTURE_FOLDER), PICTURE_FILE);
  // Swapped, so the list never reads half of it.
  writeFileSync(`${file}.tmp`, picture);
  renameSync(`${file}.tmp`, file);
}

/** The picture of a project as a `data:` address, or undefined if it has none. */
export function readPicture(root: string): string | undefined {
  let picture;
  try {
    picture = readFileSync(join(privateFolder(root, PICTURE_FOLDER), PICTURE_FILE));
  } catch {
    return undefined;
  }
  if (!isPicture(picture)) return undefined;
  return `data:image/jpeg;base64,${picture.toString('base64')}`;
}
