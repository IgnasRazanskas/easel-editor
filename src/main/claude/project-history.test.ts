import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { ProjectHistory as History } from '../../shared/claude';
import { ProjectHistory } from './project-history';
import { MAX_FILE_BYTES } from './snapshots';

let root: string;
let history: ProjectHistory;

const start = (): ProjectHistory => new ProjectHistory(root, (action) => action());

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-history-'));
  history = start();
  write('src/door.mjs', 'first');
  write('public/wood.png', Buffer.from([0, 1, 2, 3]));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function write(path: string, contents: string | Buffer): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), contents);
}
const read = (path: string): string => readFileSync(join(root, path), 'utf8');
const has = (path: string): boolean => existsSync(join(root, path));
const kept = (): string[] => readdirSync(join(root, '.easel/snapshots/contents'));

/** A message for which Claude does something. */
async function message(item: string, work: () => void = () => undefined): Promise<void> {
  await history.begin({ chat: 'chat', item, text: item });
  work();
  await history.finish(item, Promise.resolve());
}
const entryOf = async (item: string): Promise<History['entries'][number]> =>
  (await history.describe()).entries.find((entry) => entry.message?.item === item)!;
async function goBack(item: string, side: 'before' | 'after'): Promise<string[]> {
  return (await history.goBack({ entry: (await entryOf(item)).id, side })).problems;
}

it('brings back changed, deleted, new and moved files, and folders', async () => {
  mkdirSync(join(root, 'public/empty'));
  await message('one', () => {
    write('src/door.mjs', 'second');
    write('src/new/window.mjs', 'window');
    rmSync(join(root, 'public/wood.png'));
    rmSync(join(root, 'public/empty'), { recursive: true });
    write('public/empty', 'a file now');
  });
  expect((await entryOf('one')).changed).toEqual({
    count: 4,
    paths: ['public/empty', 'public/wood.png', 'src/door.mjs', 'src/new/window.mjs'],
  });

  expect(await goBack('one', 'before')).toEqual([]);
  expect(read('src/door.mjs')).toBe('first');
  expect([...readFileSync(join(root, 'public/wood.png'))]).toEqual([0, 1, 2, 3]);
  expect(readdirSync(join(root, 'public/empty'))).toEqual([]);
  expect(has('src/new')).toBe(false);
  // It is a version that is known already.
  expect((await history.read()).entries).toHaveLength(1);

  expect(await goBack('one', 'after')).toEqual([]);
  expect(read('src/new/window.mjs')).toBe('window');
  expect(read('public/empty')).toBe('a file now');
  expect(has('public/wood.png')).toBe(false);
});

it('follows a name that differs only in its case', async () => {
  await message('one', () => {
    rmSync(join(root, 'src/door.mjs'));
    write('src/Door.mjs', 'first');
  });
  await goBack('one', 'before');
  expect(readdirSync(join(root, 'src'))).toEqual(['door.mjs']);
  await goBack('one', 'after');
  expect(readdirSync(join(root, 'src'))).toEqual(['Door.mjs']);
});

it('keeps the version of now before it goes back', async () => {
  await message('one', () => write('src/door.mjs', 'second'));
  write('src/door.mjs', 'by hand');
  expect((await history.read()).current).not.toBe((await entryOf('one')).after);
  await goBack('one', 'before');
  const { entries, current } = await history.read();
  expect(entries).toHaveLength(2);
  expect(entries[0]!.message).toBeNull();
  expect(current).toBe(entries[1]!.before);
  await history.goBack({ entry: entries[0]!.id, side: 'before' });
  expect(read('src/door.mjs')).toBe('by hand');
});

it('leaves dependencies, builds, large files and other hidden folders alone', async () => {
  write('public/film.mp4', '');
  truncateSync(join(root, 'public/film.mp4'), MAX_FILE_BYTES + 1);
  for (const path of ['node_modules/a.js', 'dist/a.js', '.git/a', '.easel/user.json']) {
    write(path, 'old');
  }
  write('.easel/project.json', 'old');
  await message('one', () => {
    for (const path of ['node_modules/a.js', 'dist/a.js', '.git/a', '.easel/user.json']) {
      write(path, 'new');
    }
    write('.easel/project.json', 'new');
    // It could not be kept before, so deleting it would lose it.
    write('public/film.mp4', 'short');
  });
  expect(await goBack('one', 'before')).toEqual([]);
  for (const path of ['node_modules/a.js', 'dist/a.js', '.git/a', '.easel/user.json']) {
    expect(read(path)).toBe('new');
  }
  expect(read('.easel/project.json')).toBe('old');
  expect(read('public/film.mp4')).toBe('short');
});

it('brings back what models were split into, with the files', async () => {
  write('.easel/models/robot.json', 'old');
  await message('one', () => {
    write('.easel/models/robot.json', 'new');
    write('.easel/models/lamp.json', 'new');
  });
  expect(await goBack('one', 'before')).toEqual([]);
  expect(read('.easel/models/robot.json')).toBe('old');
  expect(has('.easel/models/lamp.json')).toBe(false);
});

it('does not replace a file that is too large to be kept', async () => {
  await message('one', () => truncateSync(join(root, 'src/door.mjs'), MAX_FILE_BYTES + 1));
  expect(await goBack('one', 'before')).toEqual([expect.stringContaining('src/door.mjs: It is')]);
  expect(readFileSync(join(root, 'src/door.mjs'))).toHaveLength(MAX_FILE_BYTES + 1);
});

it('keeps the same contents once, and drops the oldest with what only they had', async () => {
  await history.setLimit(5);
  for (let i = 0; i < 7; i++) await message(`${i}`, () => write('src/door.mjs', `version ${i}`));
  const { entries, limit, size } = await history.read();
  expect(limit).toBe(5);
  expect(entries.map(({ message }) => message!.item)).toEqual(['6', '5', '4', '3', '2']);
  // The image, six contents of the script and as many versions.
  expect(kept()).toHaveLength(1 + 6 + 6);
  const sizes = kept().map((name) => statSync(join(root, '.easel/snapshots/contents', name)).size);
  expect(size).toBe(sizes.reduce((sum, bytes) => sum + bytes));
  await goBack('2', 'before');
  expect(read('src/door.mjs')).toBe('version 1');
});

it('goes on after a restart', async () => {
  await message('one', () => write('src/door.mjs', 'second'));
  await history.setLimit(20);
  history = start();
  expect(await history.read()).toMatchObject({
    limit: 20,
    entries: [{ message: { item: 'one' } }],
  });
  await goBack('one', 'before');
  expect(read('src/door.mjs')).toBe('first');
  expect(read('.easel/snapshots/.gitignore')).toBe('*\n');
});

it('clears everything, and starts anew', async () => {
  await message('one', () => write('src/door.mjs', 'second'));
  await history.clear();
  expect(await history.read()).toEqual({ entries: [], limit: 10, size: 0, current: null });
  expect(read('src/door.mjs')).toBe('second');
  await message('two', () => write('src/door.mjs', 'third'));
  await goBack('two', 'before');
  expect(read('src/door.mjs')).toBe('second');
});

it('keeps nothing if the user does not want it', async () => {
  await history.setLimit(0);
  await message('one', () => write('src/door.mjs', 'second'));
  expect(await history.read()).toMatchObject({ entries: [], size: 0 });
});

it('changes nothing if a part of the version is missing', async () => {
  await message('one', () => {
    write('src/door.mjs', 'second');
    write('src/new.mjs', 'new');
  });
  const hash = createHash('sha256').update('first').digest('hex');
  rmSync(join(root, `.easel/snapshots/contents/${hash}.gz`));
  await expect(goBack('one', 'before')).rejects.toThrow('nothing was changed');
  expect(read('src/new.mjs')).toBe('new');
});

it('writes only below the project, also if the versions come from someone else', async () => {
  await message('one', () => write('src/door.mjs', 'second'));
  const file = join(root, '.easel/snapshots/history.json');
  const saved = JSON.parse(readFileSync(file, 'utf8')) as { entries: { before: string }[] };
  const folder = join(root, '.easel/snapshots/contents');
  const version = gunzipSync(readFileSync(join(folder, `${saved.entries[0]!.before}.gz`)));
  for (const path of [
    '../evil.txt',
    '.git/hooks/pre-commit',
    'src/../../evil.txt',
    '/evil.txt',
    // Elsewhere it is a file in a folder of the project that is named `C:`.
    ...(process.platform === 'win32' ? ['C:/evil.txt'] : []),
  ]) {
    const data = version.toString().replaceAll('src/door.mjs', path);
    const hash = createHash('sha256').update(data).digest('hex');
    writeFileSync(join(folder, `${hash}.gz`), gzipSync(data));
    saved.entries[0]!.before = hash;
    writeFileSync(file, JSON.stringify(saved));
    history = start();
    await expect(goBack('one', 'before'), path).rejects.toThrow('not a file of this project');
  }
  expect(read('src/door.mjs')).toBe('second');
});
