import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { isPicture, readPicture, writePicture } from './project-picture';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-picture-'));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const jpeg = (last: number): Uint8Array => new Uint8Array([0xff, 0xd8, 0xff, last]);

it('keeps the last picture of a project, out of version control', () => {
  expect(readPicture(root)).toBeUndefined();
  writePicture(root, jpeg(1));
  writePicture(root, jpeg(2));
  const base64 = Buffer.from(jpeg(2)).toString('base64');
  expect(readPicture(root)).toBe(`data:image/jpeg;base64,${base64}`);
  expect(readFileSync(join(root, '.easel/picture/.gitignore'), 'utf8')).toBe('*\n');
});

it('takes nothing else than a JPEG of a sensible size', () => {
  expect(isPicture(jpeg(0))).toBe(true);
  expect(isPicture(new Uint8Array([1, 2, 3]))).toBe(false);
  expect(isPicture('text')).toBe(false);
  const large = new Uint8Array(1024 * 1024);
  large.set(jpeg(0));
  expect(isPicture(large)).toBe(false);
  mkdirSync(join(root, '.easel/picture'), { recursive: true });
  writeFileSync(join(root, '.easel/picture/scene.jpg'), 'no picture');
  expect(readPicture(root)).toBeUndefined();
});

it('does not bring back a project that was deleted', () => {
  const gone = join(root, 'gone');
  expect(() => writePicture(gone, jpeg(0))).toThrow();
  expect(existsSync(gone)).toBe(false);
});
