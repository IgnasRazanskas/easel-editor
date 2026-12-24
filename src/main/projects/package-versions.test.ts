import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { TestRepository, useTestComputer } from './packages.test-helpers';
import { packageManifest, versionFolder } from './template/easel-packages.mjs';

const computer = useTestComputer();
let remote: TestRepository;
let first: string;
let second: string;
beforeEach(() => {
  remote = new TestRepository(computer(), 'tween');
  first = remote.release('1.0.0');
  second = remote.release('1.1.0');
});

const add = (project?: string, version?: string) =>
  computer().change({ action: 'add', name: 'tween', version }, project);
const use = (version: string | null, project?: string) =>
  computer().change({ action: 'use', name: 'tween', version }, project);
const list = () => computer().change({ action: 'add-url', url: remote.url, name: '' });
const pinned = (version: string, commit: string) => ({
  tween: { source: 'local', url: remote.url, version, commit },
});

it('lets two projects use different versions, and updates only one of them', async () => {
  const other = computer().project('other');
  await list();
  await add(undefined, 'v1.0.0');
  await add(other);
  expect(computer().links()).toEqual(pinned('v1.0.0', first));
  expect(computer().links(other)).toEqual(pinned('v1.1.0', second));
  expect(await computer().code('tween')).toContain('1.0.0');
  expect(await computer().code('tween', other)).toContain('1.1.0');
  expect(await computer().item('tween')).toMatchObject({
    available: true,
    url: remote.url,
    usedVersion: 'v1.0.0',
    versionsHere: ['v1.1.0', 'v1.0.0', 'main'],
    info: { version: '1.0.0' },
    online: { downloaded: { name: 'v1.0.0', commit: first } },
  });

  const third = remote.release('1.2.0');
  const before = readFileSync(join(other, packageManifest), 'utf8');
  await computer().change({ action: 'check', names: ['tween'] });
  expect((await computer().item('tween')).online!.versions[0]!.name).toBe('v1.2.0');
  expect(await use('v1.2.0')).toEqual({ name: 'tween', warning: undefined });
  expect(computer().links()).toEqual(pinned('v1.2.0', third));
  expect(await computer().code('tween')).toContain('1.2.0');
  expect(readFileSync(join(other, packageManifest), 'utf8')).toBe(before);
  expect(await computer().code('tween', other)).toContain('1.1.0');
  expect(computer().trashed).toEqual([]);

  // A version that is there does not need the repository.
  renameSync(remote.folder, `${remote.folder}-gone`);
  await use('v1.0.0');
  expect(await computer().code('tween')).toContain('1.0.0');
  await expect(use('v9.0.0')).rejects.toThrow(/repository/i);
  expect(computer().links()).toEqual(pinned('v1.0.0', first));
});

it('keeps the files of a version from being changed', async () => {
  await list();
  await add();
  const { folder } = await computer().item('tween');
  expect(() => writeFileSync(join(folder!, 'index.js'), 'changed')).toThrow(/EPERM|EACCES/);
  await expect(computer().change({ action: 'add-editor', name: 'tween' })).rejects.toThrow(
    /Edit a Copy/,
  );
});

it('removes the versions that no project uses', async () => {
  await list();
  await add(undefined, 'v1.0.0');
  await use('v1.1.0');
  const clean = () => computer().change({ action: 'clean' });
  computer().answer = 1; // cancel
  expect(await clean()).toBeNull();
  expect(computer().questions[0]!.detail).toContain('tween 1.0.0');
  computer().answer = 0;
  expect(await clean()).toEqual({ name: '', count: 1 });
  expect(computer().trashed).toEqual([versionFolder(remote.url, first)]);
  expect(await computer().code('tween')).toContain('1.1.0');
  expect(await clean()).toEqual({ name: '', count: 0 });
});
