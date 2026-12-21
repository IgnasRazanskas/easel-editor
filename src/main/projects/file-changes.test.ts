import type * as Fs from 'node:fs/promises';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const lock = vi.hoisted(() => ({ renames: 0, isLocked: true }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof Fs>();
  return {
    ...actual,
    rename: (...args: Parameters<typeof actual.rename>) => {
      lock.renames++;
      if (!lock.isLocked) return actual.rename(...args);
      const error = Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
      return Promise.reject(error);
    },
  };
});

const { renameOrCopy, updateReferences } = await import('./file-changes');

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-file-changes-'));
  lock.renames = 0;
  lock.isLocked = true;
  mkdirSync(join(root, 'old', 'inner'), { recursive: true });
  writeFileSync(join(root, 'old', 'a.txt'), 'a');
  writeFileSync(join(root, 'old', 'inner', 'b.txt'), 'b');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('renameOrCopy', () => {
  it('copies a folder that another program keeps locked, and removes the old one', async () => {
    expect(await renameOrCopy(join(root, 'old'), join(root, 'new'))).toBeNull();
    expect(lock.renames).toBeGreaterThan(1); // it waited for the lock to end first
    expect(readdirSync(root)).toEqual(['new']);
    expect(readdirSync(join(root, 'new'), { recursive: true }).sort()).toEqual([
      'a.txt',
      'inner',
      expect.stringMatching(/^inner[\\/]b\.txt$/),
    ]);
  });

  it('renames when the lock ends in time', async () => {
    setTimeout(() => (lock.isLocked = false), 20);
    expect(await renameOrCopy(join(root, 'old'), join(root, 'new'))).toBeNull();
    expect(readdirSync(root)).toEqual(['new']);
  });

  it('does not copy a file that is locked', async () => {
    await expect(renameOrCopy(join(root, 'old', 'a.txt'), join(root, 'b.txt'))).rejects.toThrow(
      /in use by another program/,
    );
  });
});

it('moves UI assets without renaming literal text or translation keys', () => {
  const file = (font: string) =>
    JSON.stringify(
      {
        objects: [
          { components: [{ type: 'element', kind: 'text', font, key: 'a.ttf', text: 'a.ttf' }] },
        ],
      },
      null,
      2,
    ) + '\n';
  expect(updateReferences(file('a.ttf'), new Map([['a.ttf', 'b.ttf']]))).toBe(file('b.ttf'));
});

it('updates saved sound asset paths and keeps slot names', () => {
  const before = 'old/sound.wav';
  const after = 'new/sound.wav';
  const file = (audio: string): string =>
    JSON.stringify(
      {
        objects: [{ components: [{ type: 'sound', slots: { [before]: { audio } } }] }],
      },
      null,
      2,
    ) + '\n';
  expect(updateReferences(file(before), new Map([[before, after]]))).toBe(file(after));
});
