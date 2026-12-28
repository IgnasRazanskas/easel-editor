import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { RecoveryInfo } from '../../shared/ipc';
import { describeCopies, isRecoveryPart, nameAssets, RecoveryFiles } from './recovery';

let root: string;
let level: string;
let files: RecoveryFiles;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-recovery-'));
  mkdirSync(join(root, 'public'));
  level = join(root, 'public', 'Level.scene.json');
  writeFileSync(level, 'saved');
  files = new RecoveryFiles(root);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const scene = (path: string | null): RecoveryInfo => ({
  name: 'Level',
  path,
  prefab: null,
  instance: null,
});
const write = async (info: RecoveryInfo, ...texts: string[]): Promise<void> => {
  const kind = info.prefab === null ? 'scene' : 'prefab';
  for (const [i, text] of texts.entries()) {
    await files.write({
      kind,
      info: i === 0 ? info : null,
      text,
      isLast: i === texts.length - 1,
    });
  }
};
const copies = (): string[] =>
  readdirSync(join(root, '.easel', 'recovery')).filter((name) => name !== '.gitignore');

it('keeps the last complete copy, out of version control and apart from the file', async () => {
  await write(scene(level), 'one\n', 'two');
  await files.write({ kind: 'scene', info: scene(level), text: 'half', isLast: false });
  const [copy, ...others] = await new RecoveryFiles(root).read(null);
  expect(others).toEqual([]);
  expect(copy).toMatchObject({ kind: 'scene', ...scene(level), contents: 'one\ntwo' });
  expect(existsSync(join(root, '.easel', 'recovery', '.gitignore'))).toBe(true);
  await files.clear('scene');
  expect(copies()).toEqual([]);
});

it('ignores the rest of a copy that was cleared', async () => {
  await files.write({ kind: 'scene', info: scene(level), text: 'one', isLast: false });
  await files.clear('scene');
  await files.write({ kind: 'scene', info: null, text: 'two', isLast: true });
  expect(copies()).toEqual([]);
});

it('deletes the copies when the editor closes, unless it crashed', async () => {
  await write(scene(level), 'one');
  files.close(true);
  expect(copies()).toEqual(['scene.recovery']);
  files = new RecoveryFiles(root);
  const writing = write({ ...scene(null), prefab: 'lamp' }, 'two');
  files.close(false);
  await writing;
  expect(await new RecoveryFiles(root).read(null)).toEqual([]);
});

it('only takes over a path outside of the project if it is the last scene', async () => {
  const outside = join(tmpdir(), 'Other.scene.json');
  await write(scene(outside), 'one');
  expect(await files.read(null)).toMatchObject([{ path: null, contents: 'one' }]);
  expect(await files.read(outside)).toMatchObject([{ path: outside }]);
});

it('skips a damaged copy', async () => {
  await write(scene(level), 'one');
  writeFileSync(join(root, '.easel', 'recovery', 'scene.recovery'), 'nonsense');
  expect(await files.read(null)).toEqual([]);
});

it('tells when a file was changed after the copy', async () => {
  await write(scene(level), 'one');
  await write(
    { name: 'Lamp', path: 'public/Lamp.prefab.json', prefab: 'lamp', instance: null },
    'x',
  );
  const later = new Date(Date.now() + 60_000);
  utimesSync(level, later, later);
  const { detail } = describeCopies(await files.read(null));
  expect(detail).toContain('unsaved changes to the scene Level and the prefab Lamp from');
  expect(detail).toContain('The file of the scene Level was changed after that');
});

it('names the assets that were not saved', async () => {
  const name = nameAssets(['ui/a.png', 'b.png', 'c.png', 'd.png', 'e.png', 'f.png', 'g.png']);
  expect(name).toBe('a.png, b.png, c.png, d.png, e.png and 2 more');
  const info = { ...scene(null), name: nameAssets(['old/Wood.material.json']) };
  await files.write({ kind: 'assets', info, text: '[]', isLast: true });
  const copies = await files.read(null);
  expect(copies).toMatchObject([{ kind: 'assets', contents: '[]' }]);
  expect(describeCopies(copies).detail).toContain('unsaved changes to Wood.material.json from');
});

it('checks what the editor sends', () => {
  const part = { kind: 'scene', info: scene(null), text: '', isLast: true };
  expect(isRecoveryPart(part)).toBe(true);
  expect(isRecoveryPart({ ...part, info: null })).toBe(true);
  expect(isRecoveryPart({ ...part, kind: '../x' })).toBe(false);
  expect(isRecoveryPart({ ...part, info: { name: 'Level' } })).toBe(false);
});
