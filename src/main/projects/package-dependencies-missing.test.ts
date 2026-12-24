import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { beforeEach, expect, it } from 'vitest';
import { TestRepository, useTestComputer, write } from './packages.test-helpers';
import { ProjectSession } from './session';
import { packageManifest, versionFolder } from './template/easel-packages.mjs';

const computer = useTestComputer();
let net: TestRepository;
let voice: TestRepository;
let inventory: TestRepository;

const needs = (...others: [TestRepository, string][]) => ({
  easel: {
    api: 2,
    dependencies: Object.fromEntries(
      others.map(([{ url }, version]) => [url.split('/').pop()!, { url, version }]),
    ) as Record<string, { url: string; version: string }>,
  },
});

beforeEach(async () => {
  net = new TestRepository(computer(), 'net');
  voice = new TestRepository(computer(), 'voice');
  inventory = new TestRepository(computer(), 'inventory');
  net.release('1.0.0', { displayName: 'Multiplayer', ...needs() });
  voice.release('1.0.0', { displayName: 'Voice Chat', ...needs([net, '1.0.0']) });
  inventory.release('1.0.0', { displayName: 'Inventory', ...needs([voice, '1.0.0']) });
  // Games of this Easel, so that nobody is asked about their files.
  write(computer().game, { 'src/easel/api.json': '{ "api": 2 }' });
  await computer().change({ action: 'add-url', url: inventory.url, name: '' });
});

const add = (name: string, version?: string) => computer().change({ action: 'add', name, version });
const versions = () =>
  Object.fromEntries(
    Object.entries(computer().links()).map(([name, { version, auto }]) => [
      name,
      version + (auto ? ' auto' : ''),
    ]),
  );
const all = { inventory: 'v1.0.0', voice: 'v1.0.0 auto', net: 'v1.0.0 auto' };

it('leaves the project as it was if one of the downloads fails', async () => {
  net.publish({ 'package.json': '{ "name": "net", "easel": { "api": 2 } }', 'README.md': '' });
  net.git('rm', '--quiet', 'index.js');
  net.publish({}, 'v1.2.0');
  await expect(add('inventory')).rejects.toThrow(/not a package/);
  expect(existsSync(join(computer().game, packageManifest))).toBe(false);
});

it('uses the folder of the user for what a package needs', async () => {
  const mine = computer().project('My Multiplayer');
  write(mine, {
    'package.json': JSON.stringify({ name: 'net', displayName: 'Multiplayer', version: '3.0.0' }),
    'index.js': 'mine',
  });
  computer().chosenFolder = mine;
  await computer().change({ action: 'register', name: '' });
  const result = await add('inventory');
  expect(result!.warning).toBe(
    'Voice Chat 1.0.0 needs Multiplayer 1.0.0 or a newer 1.x. This project has Multiplayer 3.0.0.',
  );
  expect(computer().questions[0]!.detail).toContain('Adds Multiplayer 3.0.0 from your folder');
  expect(computer().links()['net']).toEqual({ source: 'local', url: net.url, auto: true });
  expect(await computer().code('net')).toBe('mine');
});

it('tells what is missing in a project, and adds it', async () => {
  await add('inventory');
  const { inventory: link } = computer().links();
  computer().writeLinks({ inventory: link });
  const missing = 'Inventory 1.0.0 needs voice 1.0.0 or a newer 1.x. It is not in this project.';
  const session = new ProjectSession({ path: computer().game, name: 'game' });
  expect((await session.contents()).problems).toContain(missing);
  expect(await computer().item('inventory')).toMatchObject({ problems: [missing], canFix: true });
  await expect(build({ root: computer().game, logLevel: 'silent' })).rejects.toThrow(
    /Inventory needs the package "voice", which is not in this project/,
  );
  await add('inventory');
  expect(versions()).toEqual(all);
  expect((await computer().item('inventory')).problems).toBeUndefined();
});

it('downloads all that a project from another computer needs', async () => {
  await add('inventory');
  const links = computer().links();
  const folders = Object.values(links).map(({ url, commit }) => versionFolder(url!, commit!));
  for (const folder of folders) await computer().host().trash(folder);
  expect(await computer().item('net')).toMatchObject({ available: false });
  await computer().change({ action: 'use', name: 'inventory', version: null });
  expect(computer().links()).toEqual(links);
  // What it needs is only known once it is there.
  await computer().change({ action: 'use', name: 'inventory', version: null });
  for (const name of ['inventory', 'voice', 'net']) {
    expect(await computer().item(name), name).toMatchObject({ available: true });
  }
});
