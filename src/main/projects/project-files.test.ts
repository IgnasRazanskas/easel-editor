import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { write } from './packages.test-helpers';
import { PackageFiles, ProjectFiles } from './project-files';
import { ProjectSettings } from './settings';

let root: string;
let game: string;
let template: string;
let files: ProjectFiles;

beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'easel-project-files-'));
  game = join(root, 'game');
  template = join(root, 'package/template');
  write(game, {
    'art/palette.txt': 'red\n',
    'art/node_modules/x.txt': '',
    'public/tree.png': 'pixels',
    '.git/config': '',
    'src/main.js': '',
  });
  files = new ProjectFiles(game);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const read = (path: string): string => readFileSync(join(game, path), 'utf8');

it('reads, writes and lists files outside of public', async () => {
  await files.write('art/trees/.settings.json', '{}');
  await files.write('art/tree.bin', new Uint8Array([1, 0, 2]));
  expect([...(await files.read('./art/tree.bin'))]).toEqual([1, 0, 2]);
  expect(await files.list('art')).toEqual([
    { path: 'art/palette.txt', size: 4 },
    { path: 'art/tree.bin', size: 3 },
    { path: 'art/trees/.settings.json', size: 2 },
  ]);
  expect((await files.list('')).map(({ path }) => path)).toContain('src/main.js');
  expect((await files.list('')).some(({ path }) => /public|git|modules/.test(path))).toBe(false);
  expect(await files.list('gone')).toEqual([]);
  // Only what is right in there, as other folders can have very many files.
  expect((await files.list('', false)).every(({ path }) => !path.includes('/'))).toBe(true);
  expect(files.locateToRemove('art/trees')).toBe(join(game, 'art/trees'));
  await expect(files.read('art/gone.txt')).rejects.toThrow('There is no file art/gone.txt');
  expect(() => files.locateToRemove('art/gone.txt')).toThrow('There is no file');
});

it('leaves out what belongs to the game, Git, npm and Easel', async () => {
  mkdirSync(join(root, 'elsewhere'));
  symlinkSync(join(root, 'elsewhere'), join(game, 'link'), 'junction');
  symlinkSync(join(game, '.git'), join(game, 'hooks'), 'junction');
  for (const [path, reason] of [
    ['public/tree.png', 'Use easel.assets'],
    ['Public/tree.png', 'Use easel.assets'],
    ['.git/config', 'belongs to Git'],
    ['art/../.GIT/config', 'belongs to Git'],
    ['tools/node_modules/x.js', 'belongs to Git'],
    ['.easel/project.json', 'belongs to Git'],
    ['hooks/pre-commit', 'belongs to Git'],
    ['../elsewhere/a.txt', 'not in this project'],
    [join(root, 'elsewhere/a.txt'), 'not in this project'],
    ['link/a.txt', 'leads out of this project'],
    ['', 'A path is missing'],
    ['src/easel/loader.js', 'belongs to Easel'],
    ['easel-packages.mjs', 'belongs to Easel'],
    ['art/a?.txt', 'cannot contain'],
    ['art/a. ', 'cannot end with'],
  ] as const) {
    await expect(files.write(path, 'x')).rejects.toThrow(reason);
  }
  expect(existsSync(join(root, 'elsewhere/a.txt'))).toBe(false);
  // What Easel writes can be read.
  await expect(files.read('src/easel/loader.js')).rejects.toThrow('There is no file');
});

it('installs a folder again without losing what someone changed', async () => {
  const settings = new ProjectSettings(game);
  const install = async () => {
    const known = settings.readInstalled('trees');
    try {
      return await files.install(template, 'art', known);
    } finally {
      settings.setInstalled('trees', known);
    }
  };
  write(template, {
    'bake.json': '{ "size": 1 }\n',
    'palette.txt': 'green\n',
    'notes/how.md': 'Bake\n',
  });
  expect(await install()).toEqual({
    added: ['art/bake.json', 'art/notes/how.md'],
    updated: [],
    kept: ['art/palette.txt'], // it was there before
  });
  expect(read('art/palette.txt')).toBe('red\n');
  expect(await install()).toEqual({ added: [], updated: [], kept: ['art/palette.txt'] });

  // Git can give it other line endings, which changes nothing.
  write(game, { 'art/notes/how.md': 'Bake\r\n', 'art/bake.json': '{ "size": 9 }' });
  write(template, { 'bake.json': '{ "size": 2 }\n', 'notes/how.md': 'Bake slowly\n' });
  expect(await install()).toEqual({
    added: [],
    updated: ['art/notes/how.md'],
    kept: ['art/bake.json', 'art/palette.txt'],
  });
  expect(read('art/bake.json')).toBe('{ "size": 9 }');
  rmSync(join(game, 'art/bake.json'));
  expect(await install()).toMatchObject({ added: ['art/bake.json'] });
  expect(Object.keys(settings.readInstalled('trees'))).toEqual([
    'art/bake.json',
    'art/notes/how.md',
  ]);
  expect(settings.readInstalled('maps')).toEqual({});

  // For what nobody should change, also without knowing what was there before.
  expect(await files.install(template, 'art', {}, true)).toEqual({
    added: [],
    updated: ['art/palette.txt'],
    kept: [],
  });
  expect(read('art/palette.txt')).toBe('green\n');
});

it('says how far it came if a file cannot be written, and goes on the next time', async () => {
  write(template, { 'a.txt': 'a', 'b.txt': 'b', 'c.txt': 'c' });
  mkdirSync(join(game, 'art/b.txt'));
  const known = {};
  await expect(files.install(template, 'art', known)).rejects.toThrow(
    /^art\/b\.txt could not be written: .* 1 of 3 files are done\. Try again to go on\.$/,
  );
  expect(Object.keys(known)).toEqual(['art/a.txt']);
  rmSync(join(game, 'art/b.txt'), { recursive: true });
  expect((await files.install(template, 'art', known)).added).toEqual(['art/b.txt', 'art/c.txt']);
  // One path that is not allowed keeps all of it out.
  write(template, { 'src/easel/own.js': '' });
  await expect(files.install(template, '', {})).rejects.toThrow('belongs to Easel');
  expect(existsSync(join(game, 'a.txt'))).toBe(false);
  await expect(files.install(join(root, 'nothing'), '', {})).rejects.toThrow('no files');
});

it('reads the files of a package, but not those around it or what tools made', async () => {
  const folder = join(root, 'package');
  write(folder, {
    'server/door/src/lib.rs': 'fn',
    'server/door/target/CACHEDIR.TAG': 'Signature',
    'server/door/target/debug/door.exe': '',
    'server/node_modules/x.js': '',
  });
  symlinkSync(game, join(folder, 'link'), 'junction');
  const own = new PackageFiles('doors', folder);
  expect(await own.list('server')).toEqual([{ path: 'server/door/src/lib.rs', size: 2 }]);
  expect(await own.list('gone')).toEqual([]);
  expect(new TextDecoder().decode(await own.read('server/door/src/lib.rs'))).toBe('fn');
  await expect(own.read('gone.txt')).rejects.toThrow('no file gone.txt in the package doors');
  for (const path of ['../game/src/main.js', 'link/src/main.js', game]) {
    await expect(own.read(path)).rejects.toThrow('is not in the package doors');
  }
  const result = await files.install(own.locate('server/door'), 'server/door', {});
  expect(result.added).toEqual(['server/door/src/lib.rs']);
});
