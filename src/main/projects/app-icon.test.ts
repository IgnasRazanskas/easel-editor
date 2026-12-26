import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appIconFile, favicon, PROGRAM_SIZES, tileIcon, type IconImage } from './app-icon';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-icon-'));
  mkdirSync(join(root, 'public'));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

/** An image whose PNG is one byte with the width that it was resized to. */
function image(width: number, height: number, isEmpty = false): IconImage {
  const self: IconImage = {
    isEmpty: () => isEmpty,
    getSize: () => ({ width, height }),
    crop: (area) => image(area.width, area.height),
    resize: (size) => ({ ...self, toPNG: () => new Uint8Array([size.width]) }),
    toPNG: () => new Uint8Array(),
  };
  return self;
}

it('finds the image that the game settings name, inside public only', () => {
  const settings = (value: string): void =>
    writeFileSync(join(root, 'public/game-settings.json'), value);
  expect(appIconFile(root)).toBeNull();
  settings('{ "icon": "art/icon.png" }');
  expect(appIconFile(root)).toBe(join(root, 'public/art/icon.png'));
  for (const contents of ['{}', '{ "icon": "../secret.png" }', 'not JSON']) {
    settings(contents);
    expect(appIconFile(root)).toBeNull();
  }
});

it('writes an ICO file with a square PNG of each size', () => {
  const wide = image(200, 100);
  const crop = vi.fn(() => image(100, 100));
  const file = Buffer.from(favicon({ ...wide, crop }));
  expect(crop).toHaveBeenCalledWith({ x: 50, y: 0, width: 100, height: 100 });
  expect([file.readUInt16LE(2), file.readUInt16LE(4)]).toEqual([1, 3]);
  [16, 32, 48].forEach((size, i) => {
    const at = 6 + 16 * i;
    expect(file.readUInt8(at)).toBe(size);
    expect(file[file.readUInt32LE(at + 12)]).toBe(size);
  });
  expect(file.length).toBe(6 + 16 * 3 + 3);

  const large = Buffer.from(favicon(image(512, 512), PROGRAM_SIZES));
  expect(large.readUInt16LE(4)).toBe(PROGRAM_SIZES.length);
  expect(large.readUInt8(6 + 16 * PROGRAM_SIZES.indexOf(256))).toBe(0); // means 256
});

it('gives the list of projects an address, unless the image cannot be read', () => {
  expect(tileIcon(image(64, 64))).toMatch(/^data:image\/png;base64,/);
  expect(tileIcon(image(0, 0, true))).toBeUndefined();
});
