import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { linkPackage, registerPackage } from './packages';
import {
  packageFiles,
  packageList,
  packageManifest,
  registryFile,
} from './template/easel-packages.mjs';

let root: string;
let game: string;
let folder: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-packages-'));
  vi.stubEnv('EASEL_USER_DATA_DIR', join(root, 'registry'));
  game = join(root, 'project');
  folder = join(root, 'Tween library');
  mkdirSync(game);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

it('links two projects by name and repairs both with one location change', () => {
  const other = join(root, 'second');
  mkdirSync(other);
  registerPackage(game, 'tween', folder, 'create');
  expect(packageList(game)).toEqual([]);
  expect(packageList(other, true)).toMatchObject([
    { name: 'tween', linked: false, available: true },
  ]);
  for (const project of [game, other]) {
    linkPackage(project, 'tween', true);
    expect(JSON.parse(readFileSync(join(project, packageManifest), 'utf8'))).toEqual({
      version: 1,
      packages: { tween: { source: 'local' } },
    });
  }
  const moved = join(root, 'new name');
  renameSync(folder, moved);
  expect(packageList(game)).toMatchObject([{ name: 'tween', linked: true, available: false }]);
  registerPackage(game, 'tween', moved, 'locate');
  expect(packageList(other)[0]).toMatchObject({ folder: moved, available: true });
  linkPackage(game, 'tween', false);
  expect(packageList(game)).toEqual([]);
  expect(existsSync(join(moved, 'index.js'))).toBe(true);
  expect(packageList(other)).toHaveLength(1);
});

it('registers existing code and assets without writing to them or including private files', async () => {
  mkdirSync(join(folder, 'scripts'), { recursive: true });
  mkdirSync(join(folder, 'assets', 'node_modules'), { recursive: true });
  for (const file of [
    'index.ts',
    'scripts/Walk.mjs',
    'scripts/types.d.ts',
    '.env',
    'assets/.env',
    'assets/node_modules/private',
    'assets/One.prefab.json',
  ]) {
    writeFileSync(join(folder, file), 'existing');
  }
  expect(() => registerPackage(game, 'tween', folder, 'create')).toThrow(/empty/);
  registerPackage(game, 'tween', folder, 'register');
  expect(await packageFiles(folder)).toEqual({
    entry: 'index.ts',
    scripts: ['index.ts', 'scripts/Walk.mjs'],
    assets: ['assets/One.prefab.json'],
    folders: ['assets', 'scripts'],
  });
  expect(readFileSync(join(folder, 'index.ts'), 'utf8')).toBe('existing');
  expect(() => registerPackage(game, 'tween', game, 'register')).toThrow(/registered/);
  expect(() => registerPackage(game, 'duplicate', folder, 'register')).toThrow(/registered/);
});

it('rejects invalid names, overlapping folders and damaged lists without overwriting them', () => {
  for (const name of ['../oops', 'x/y', 'playcanvas', 'bad name', '__proto__']) {
    expect(() => registerPackage(game, name, folder, 'create')).toThrow(/reserved/);
  }
  expect(() => registerPackage(game, 'tween', root, 'register')).toThrow(/separate/);
  expect(() => registerPackage(game, 'tween', join(game, 'pkg'), 'create')).toThrow(/separate/);
  registerPackage(game, 'tween', folder, 'create');
  linkPackage(game, 'tween', true);
  writeFileSync(registryFile(), '{');
  expect(() => registerPackage(game, 'other', folder, 'register')).toThrow(/Cannot read/);
  expect(readFileSync(registryFile(), 'utf8')).toBe('{');
  writeFileSync(join(game, packageManifest), '{"version":2}');
  expect(() => linkPackage(game, 'tween', false)).toThrow(/unsupported/);
});
