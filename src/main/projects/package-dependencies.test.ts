import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { TestRepository, useTestComputer, write } from './packages.test-helpers';
import { packageManifest } from './template/easel-packages.mjs';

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
const remove = (name: string) => computer().change({ action: 'remove', name });
const versions = () =>
  Object.fromEntries(
    Object.entries(computer().links()).map(([name, { version, auto }]) => [
      name,
      version + (auto ? ' auto' : ''),
    ]),
  );
const all = { inventory: 'v1.0.0', voice: 'v1.0.0 auto', net: 'v1.0.0 auto' };

it('offers to add what a package needs, and to remove it with the package', async () => {
  expect((await computer().item('inventory')).needs).toEqual([{ name: 'voice', version: '1.0.0' }]);
  computer().answer = 1; // cancel
  expect(await add('inventory')).toBeNull();
  expect(existsSync(join(computer().game, packageManifest))).toBe(false);
  expect(computer().questions).toHaveLength(1);
  const { message, detail, buttons } = computer().questions[0]!;
  expect([message, ...buttons]).toEqual(['Import Inventory 1.0.0?', 'Import', 'Cancel']);
  expect(detail).toContain(`• Adds Voice Chat 1.0.0 from ${voice.url}`);
  expect(detail).toContain(`• Adds Multiplayer 1.0.0 from ${net.url}`);

  computer().answer = 0;
  expect(await add('inventory')).toEqual({ name: 'inventory', warning: undefined });
  expect(versions()).toEqual(all);
  expect(await computer().code('net')).toContain('1.0.0');
  expect(await computer().item('net')).toMatchObject({ auto: true, neededBy: ['voice'] });

  await expect(remove('voice')).rejects.toThrow('Inventory needs Voice Chat. Remove it first.');
  expect(versions()).toEqual(all);
  computer().answer = 2; // cancel
  expect(await remove('inventory')).toBeNull();
  computer().answer = 1; // keep
  await remove('inventory');
  expect(versions()).toEqual({ voice: 'v1.0.0', net: 'v1.0.0 auto' });
  computer().answer = 0;
  await remove('voice');
  expect(versions()).toEqual({});
});

it('updates what a newer version needs, and explains what does not fit', async () => {
  await add('inventory');
  net.release('1.1.0', { displayName: 'Multiplayer', ...needs() });
  net.release('2.0.0', { displayName: 'Multiplayer', ...needs() });
  inventory.release('1.1.0', {
    displayName: 'Inventory',
    ...needs([voice, '1.0.0'], [net, '1.1.0']),
  });
  inventory.release('2.0.0', {
    displayName: 'Inventory',
    ...needs([voice, '1.0.0'], [net, '2.0.0']),
  });
  const before = readFileSync(join(computer().game, packageManifest), 'utf8');
  computer().questions.length = 0;
  await expect(
    computer().change({ action: 'use', name: 'inventory', version: 'v2.0.0' }),
  ).rejects.toThrow(
    'Inventory 2.0.0 needs Multiplayer 2.0.0 or a newer 2.x. Voice Chat 1.0.0 needs Multiplayer 1.0.0 or a newer 1.x. A project has one version of a package, and none fits both. Nothing was changed.',
  );
  await expect(
    computer().change({ action: 'use', name: 'net', version: 'v2.0.0' }),
  ).rejects.toThrow(
    'Voice Chat 1.0.0 needs Multiplayer 1.0.0 or a newer 1.x. This project would get Multiplayer 2.0.0.',
  );
  expect(readFileSync(join(computer().game, packageManifest), 'utf8')).toBe(before);
  expect(computer().questions).toEqual([]);

  await computer().change({ action: 'use', name: 'inventory', version: 'v1.1.0' });
  expect(computer().questions[0]!.message).toBe('Use Inventory 1.1.0?');
  expect(computer().questions[0]!.detail).toContain('• Changes Multiplayer 1.0.0 to 1.1.0');
  expect(versions()).toEqual({ ...all, inventory: 'v1.1.0', net: 'v1.1.0 auto' });
});
