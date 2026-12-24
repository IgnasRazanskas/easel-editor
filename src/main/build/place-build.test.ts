import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FilePlacement, FolderPlacement, placeAll, type Placement } from './place-build';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-place-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

function write(folder: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    const file = join(root, folder, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

/** All that is in a folder, with empty folders. */
function read(folder: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const entry of readdirSync(join(root, folder), { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    const name = path.slice(join(root, folder).length + 1).replaceAll('\\', '/');
    if (entry.isFile()) found[name] = readFileSync(path, 'utf8');
    else if (readdirSync(path).length === 0) found[name] = '(empty)';
  }
  return found;
}

const place = (name: string, to: string): FolderPlacement =>
  new FolderPlacement('the game', join(root, to), join(root, name));
const zip = (text: string): FilePlacement =>
  new FilePlacement(join(root, 'out/zips/game.zip'), (path) => writeFile(path, text));
const fine = (): Promise<void> => Promise.resolve();

const OLD_GAME = {
  '.git/HEAD': 'main',
  '.nojekyll': 'old',
  'easel-build.json': '1',
  'index.html': 'old',
  'assets/old.js': 'old',
  'maps/a/deep.json': 'old',
  data: 'a file',
};

it('replaces a build, but not what is hidden in the folder', async () => {
  write('dist', OLD_GAME);
  write('built', {
    '.nojekyll': 'new',
    'easel-build.json': '2',
    'index.html': 'new',
    'data/a.json': 'now a folder',
    maps: 'now a file',
  });
  await placeAll([place('built', 'dist'), zip('one')], fine);
  expect(read('dist')).toEqual({ '.git/HEAD': 'main', ...read('built') });
  await placeAll([zip('two')], fine);
  expect(read('out')).toEqual({ 'zips/game.zip': 'two' });
});

it('has all as before if one of them, or what comes after them, fails', async () => {
  write('dist', OLD_GAME);
  write('built', { 'easel-build.json': '2', 'index.html': 'new', data: 'new', 'more/b.js': 'b' });
  write('server', { 'server.json': '{}' });
  const broken: Placement = {
    prepare: fine,
    swap: () => Promise.reject(new Error('No space')),
    undo: fine,
    finish: fine,
  };
  const game = (): Placement => place('built', 'dist');
  await placeAll([zip('one')], fine);
  await expect(placeAll([game(), zip('two'), broken], fine)).rejects.toThrow('No space');
  expect(read('dist')).toEqual(OLD_GAME);
  expect(read('out')).toEqual({ 'zips/game.zip': 'one' });

  const confirm = (): Promise<void> => {
    expect(read('dist')['index.html']).toBe('new');
    return Promise.reject(new Error('Not kept'));
  };
  const placements = [game(), zip('two'), place('server', 'new/server')];
  await expect(placeAll(placements, confirm)).rejects.toThrow('Not kept');
  expect(read('dist')).toEqual(OLD_GAME);
  expect(read('out')).toEqual({ 'zips/game.zip': 'one' });
  expect(existsSync(join(root, 'new'))).toBe(false);

  // Nothing is touched before everything is ready.
  const late: Placement = { ...broken, prepare: () => Promise.reject(new Error('Full')) };
  await expect(placeAll([game(), late], fine)).rejects.toThrow('Full');
  expect(read('dist')).toEqual(OLD_GAME);
});

it.runIf(process.platform === 'win32')('does not replace a program that runs', async () => {
  write('server', { 'game-server.exe': 'new', 'a.json': 'new' });
  write('dist', { 'a.json': 'old' });
  const program = join(root, 'dist/game-server.exe');
  copyFileSync(join(process.env['SystemRoot']!, 'System32/PING.EXE'), program);
  const running = spawn(program, ['-n', '60', '127.0.0.1'], { windowsHide: true, stdio: 'ignore' });
  await once(running, 'spawn');
  await expect(placeAll([place('server', 'dist')], fine)).rejects.toThrow(
    /^Cannot replace the game in .*dist\. If it is running/,
  );
  expect(read('dist')['a.json']).toBe('old');
  running.kill();
  await once(running, 'exit');
  await placeAll([place('server', 'dist')], fine);
  expect(read('dist')).toEqual(read('server'));
});
