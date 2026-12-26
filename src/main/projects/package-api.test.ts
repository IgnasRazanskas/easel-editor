import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { beforeEach, expect, it } from 'vitest';
import { EASEL_API } from '../../shared/packages';
import { PlayServer } from '../play/play-server';
import { createProject } from './create-project';
import { checkPackageApis } from './package-problems';
import { TestRepository, useTestComputer, write } from './packages.test-helpers';
import { ProjectSession } from './session';
import { gameApi, packageApi } from './template/easel-packages.mjs';

const computer = useTestComputer();
let remote: TestRepository;
beforeEach(() => {
  remote = new TestRepository(computer(), 'inventory');
});

const add = (project?: string) => computer().change({ action: 'add', name: 'inventory' }, project);
const list = (name = '') => computer().change({ action: 'add-url', url: remote.url, name });
const contents = (project: string) => new ProjectSession({ path: project, name: 'g' }).contents();

/** A game like the Easel before API versions made it. */
async function oldGame(name: string): Promise<string> {
  const game = join(computer().root, name);
  await createProject(game);
  rmSync(join(game, 'src/easel/api.json'));
  return game;
}

it('has the same number everywhere', async () => {
  expect(packageApi).toBe(EASEL_API);
  const game = join(computer().root, 'new game');
  await createProject(game);
  expect(gameApi(game)).toBe(EASEL_API);
  expect(gameApi(await oldGame('old'))).toBe(1);
});

it('asks once before it updates the files of an older game, and keeps changed ones', async () => {
  remote.release('1.0.0', { displayName: 'Inventory', easel: { api: 2 } });
  await list();
  const game = await oldGame('old');
  const changed = join(game, 'src/easel/physics.js');
  const main = readFileSync(join(game, 'src/main.js'), 'utf8');
  writeFileSync(changed, '// mine');
  write(game, { 'package.json': '{ "name": "old", "dependencies": { "playcanvas": "^2.0.0" } }' });

  computer().answer = 1; // cancel
  expect(await add(game)).toBeNull();
  expect(existsSync(join(game, '.easel/packages.json'))).toBe(false);
  expect(readFileSync(changed, 'utf8')).toBe('// mine');
  const [question] = computer().questions;
  expect(question).toMatchObject({
    message: 'Import Inventory 1.0.0?',
    buttons: ['Replace Anyway', 'Cancel'],
  });
  expect(question!.detail).toContain('newer files of Easel');
  expect(question!.detail).toContain('• src/easel/physics.js');
  expect(question!.detail).not.toContain('• src/easel/physics-settings.js');

  computer().answer = 0;
  const result = await add(game);
  expect(result!.warning).toContain('npm install');
  expect(gameApi(game)).toBe(EASEL_API);
  expect(computer().trashed).toEqual([changed]);
  expect(readFileSync(changed, 'utf8')).toContain('initPhysics');
  expect(readFileSync(join(game, 'src/main.js'), 'utf8')).toBe(main);
  expect(JSON.parse(readFileSync(join(game, 'package.json'), 'utf8'))).toMatchObject({
    dependencies: {
      playcanvas: '^2.0.0',
      '@dimforge/rapier3d-compat': expect.any(String) as string,
    },
  });
  // Not a second time.
  computer().questions.length = 0;
  await computer().change({ action: 'use', name: 'inventory', version: 'v1.0.0' }, game);
  expect(computer().questions).toEqual([]);
});

it('refuses versions that need a newer Easel, or that say it wrong', async () => {
  remote.release('1.0.0', { easel: { api: 2 } });
  await list();
  remote.release('1.1.0', { easel: { api: 99 } });
  remote.release('1.2.0', { easel: { api: '2' } });
  await computer().change({ action: 'check', names: ['inventory'] });
  const use = (version: string) =>
    computer().change({ action: 'add', name: 'inventory', version }, computer().game);
  await expect(use('v1.1.0')).rejects.toThrow('inventory 1.1.0 needs a newer Easel');
  await expect(use('v1.2.0')).rejects.toThrow(/mistakes.*"easel\.api" has to be/);
  expect(existsSync(join(computer().game, '.easel/packages.json'))).toBe(false);
});

it('gives a package with an api the name it says, everywhere', async () => {
  remote.release('1.0.0', { name: '@ada/inventory', easel: { api: 2 } });
  await expect(list('bag')).rejects.toThrow('always called "inventory"');
  expect(await list()).toEqual({ name: 'inventory' });
  const folder = computer().project('Voice');
  write(folder, { 'package.json': '{ "name": "voice", "easel": { "api": 2 } }' });
  computer().chosenFolder = folder;
  const register = (name: string) => computer().change({ action: 'register', name });
  await expect(register('chat')).rejects.toThrow('always called "voice"');
  expect(await register('')).toEqual({ name: 'voice' });
});

it('opens a project with a package for a newer Easel, but does not run it', async () => {
  const folder = computer().project('Inventory');
  const info = (api: unknown): void =>
    write(folder, {
      'package.json': JSON.stringify({ name: 'inventory', version: '3.0.0', easel: { api } }),
      'editor/index.js': 'export function activate() {}',
      'index.js': 'export {};',
    });
  info(2);
  computer().chosenFolder = folder;
  await computer().change({ action: 'register', name: '' });
  const game = await oldGame('old');
  write(game, { 'src/easel/api.json': '{ "api": 2 }' });
  await add(game);
  expect(await contents(game)).toMatchObject({ problems: [], packages: [{ api: 2, editor: {} }] });

  // It was imported when the package needed less.
  rmSync(join(game, 'src/easel/api.json'));
  const { problems, packages } = await contents(game);
  expect(problems).toEqual(['inventory 3.0.0 needs newer Easel files in this project.']);
  expect(packages![0]).toMatchObject({ canFix: true });
  await expect(build({ root: game, logLevel: 'silent' })).rejects.toThrow(
    /inventory needs newer Easel files in this project/,
  );
  // Helpers of older games do not know that, so Build Game says it before it uses them.
  const check = (): void => checkPackageApis(game);
  expect(check).toThrow('inventory 3.0.0 needs newer Easel files in this project');
  await add(game);
  expect((await contents(game)).problems).toEqual([]);
  expect(check).not.toThrow();

  info(99);
  const tooNew = await contents(game);
  expect(tooNew.problems).toEqual([expect.stringContaining('needs a newer Easel')]);
  expect(tooNew.packages![0]!.editor).toBeUndefined();
  expect(check).toThrow('inventory 3.0.0 needs a newer Easel');
  expect((await computer().item('inventory', game)).problems).toEqual(tooNew.problems);
  const server = new PlayServer(game, join(computer().root, 'cache'));
  try {
    const page = { project: 'game', scene: '{}', scripts: [] };
    await expect(server.add(page)).rejects.toThrow('inventory needs a newer Easel');
  } finally {
    await server.close();
  }
});
