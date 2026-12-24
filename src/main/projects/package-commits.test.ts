import { existsSync, readdirSync } from 'node:fs';
import { beforeEach, expect, it } from 'vitest';
import { TestRepository, useTestComputer } from './packages.test-helpers';
import { versionFolder, versionsFolder } from './template/easel-packages.mjs';

const computer = useTestComputer();
let remote: TestRepository;
let first: string;
beforeEach(() => {
  remote = new TestRepository(computer(), 'tween');
  first = remote.release('1.0.0');
});

const use = (version: string | null) =>
  computer().change({ action: 'use', name: 'tween', version });
const pinned = (version: string, commit: string) => ({
  tween: { source: 'local', url: remote.url, version, commit },
});

it('pins the latest changes of a repository without versions', async () => {
  const plain = new TestRepository(computer(), 'sparks');
  plain.git('config', 'uploadpack.allowFilter', 'false');
  const old = plain.publish({ 'index.js': 'first' });
  await computer().change({ action: 'add-url', url: plain.url, name: '' });
  await computer().change({ action: 'add', name: 'sparks' });
  expect(computer().links()['sparks']).toMatchObject({ version: 'main', commit: old });
  const latest = plain.publish({ 'index.js': 'second' });
  await computer().change({ action: 'check', names: ['sparks'] });
  expect(await computer().code('sparks')).toBe('first');
  const { online } = await computer().item('sparks');
  expect(online!.downloaded).toMatchObject({ name: 'main', commit: old, branch: true });
  expect(online!.versions[0]!.commit).toBe(latest);
  await computer().change({ action: 'use', name: 'sparks', version: 'main' });
  expect(await computer().code('sparks')).toBe('second');
});

it('downloads the commit that a project from another computer says', async () => {
  computer().writeLinks(pinned('v1.0.0', first));
  expect(await computer().item('tween')).toMatchObject({
    folder: null,
    linked: true,
    available: false,
    usedVersion: 'v1.0.0',
    online: { url: remote.url, versions: [], checked: null, downloaded: null },
  });
  await use(null);
  expect(await computer().code('tween')).toContain('1.0.0');
  expect((await computer().item('tween')).online!.downloaded).toMatchObject({ name: 'v1.0.0' });

  // A commit of the branch that is not the newest one, and has no version.
  const between = remote.publish({ 'index.js': 'between' });
  remote.publish({ 'index.js': 'newest' });
  computer().writeLinks(pinned('main', between));
  await use(null);
  expect(await computer().code('tween')).toBe('between');
});

it('refuses a commit that the repository gives out but does not have in its history', async () => {
  remote.git('checkout', '--quiet', '-b', 'proposal');
  const strange = remote.publish({ 'index.js': 'steal()' });
  remote.git('checkout', '--quiet', 'main');
  // Where a site keeps what strangers propose.
  remote.git('update-ref', 'refs/pull/1/head', strange);
  remote.git('branch', '-D', 'proposal');
  computer().writeLinks(pinned('v1.0.0', strange));
  await expect(use(null)).rejects.toThrow(/not part of/);
  expect(existsSync(versionFolder(remote.url, strange))).toBe(false);
  expect(await computer().item('tween')).toMatchObject({ available: false, folder: null });
});

it('leaves everything as it was when a download fails', async () => {
  computer().writeLinks(pinned('v1.0.0', first));
  await use(null);
  remote.publish({ 'README.md': 'No package' });
  remote.git('rm', '--quiet', 'index.js');
  remote.publish({}, 'v2.0.0');
  await expect(use('v2.0.0')).rejects.toThrow(/not a package/);
  expect(computer().links()).toEqual(pinned('v1.0.0', first));
  expect(readdirSync(versionsFolder())).toHaveLength(1); // nothing unfinished
  await expect(use('v9.0.0')).rejects.toThrow(/no version v9.0.0/);
});
