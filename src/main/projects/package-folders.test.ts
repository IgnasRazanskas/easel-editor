import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import packageHelper from './template/easel-packages.mjs?raw';
import { onlineFile } from './online-packages';
import { TestRepository, useTestComputer, write } from './packages.test-helpers';
import { downloadsFolder } from './repositories';
import { readRegistry, registryFile } from './template/easel-packages.mjs';

const computer = useTestComputer();
let remote: TestRepository;
let first: string;
beforeEach(() => {
  remote = new TestRepository(computer(), 'tween');
  first = remote.release('1.0.0');
});

const change = (
  action: 'add' | 'remove' | 'locate' | 'use-folder' | 'edit-copy',
  project?: string,
) => computer().change({ action, name: 'tween' }, project);
const list = () => computer().change({ action: 'add-url', url: remote.url, name: '' });

/** What Easel had on a computer before projects had versions of their own. */
function shareOneCopy(version: string, commit: string): string {
  const folder = join(downloadsFolder(), 'tween', 'v1-abc');
  write(folder, { 'index.js': `shared ${version}` });
  const shared = { name: version, commit, date: '2026-01-01T00:00:00Z' };
  const online = { url: remote.url, versions: [shared], checked: null, downloaded: shared };
  mkdirSync(dirname(onlineFile()), { recursive: true });
  writeFileSync(registryFile(), JSON.stringify({ version: 1, packages: { tween: folder } }));
  writeFileSync(onlineFile(), JSON.stringify({ version: 1, packages: { tween: online } }));
  return folder;
}

it('uses the folder of the user in one project only', async () => {
  const other = computer().project('other');
  await list();
  await change('add');
  await change('add', other);
  computer().chosenFolder = computer().project('My Tween');
  write(computer().chosenFolder!, { 'index.js': 'mine' });
  const link = computer().links();
  await change('use-folder');
  expect(await computer().code('tween')).toBe('mine');
  expect(await computer().item('tween')).toMatchObject({ own: true, online: { downloaded: null } });
  expect((await computer().item('tween')).url).toBeUndefined();
  expect(computer().links()).toEqual(link); // others who open the project get the version
  expect(await computer().code('tween', other)).toContain('1.0.0');

  await computer().change({ action: 'use', name: 'tween', version: null });
  expect(await computer().code('tween')).toContain('1.0.0');
  await change('use-folder');
  await change('remove');
  await change('add');
  expect(await computer().code('tween')).toContain('1.0.0');
});

it('makes a copy of a version that can be changed', async () => {
  await list();
  await change('add');
  remote.publish({ 'index.js': 'newer' });
  computer().chosenFolder = join(computer().root, 'copies', 'tween');
  await change('edit-copy');
  const { folder } = await computer().item('tween');
  expect(folder).toBe(computer().chosenFolder);
  expect(await computer().code('tween')).toContain('1.0.0');
  writeFileSync(join(folder!, 'index.js'), 'changed');
  expect(existsSync(join(folder!, '.git'))).toBe(true);
  await expect(change('edit-copy')).rejects.toThrow(/new or empty/);
});

it('leaves projects with the shared copy alone until they choose a version', async () => {
  const folder = shareOneCopy('v1.0.0', first);
  const second = remote.release('1.1.0');
  const other = computer().project('other');
  const link = { tween: { source: 'local', url: remote.url, version: 'v1.0.0' } };
  computer().writeLinks(link);
  computer().writeLinks(link, other);
  expect(await computer().item('tween')).toMatchObject({
    folder,
    available: true,
    usedVersion: 'v1.0.0',
    online: { downloaded: { name: 'v1.0.0' } },
  });
  await computer().change({ action: 'use', name: 'tween', version: 'v1.1.0' });
  expect(computer().links()['tween']).toMatchObject({ version: 'v1.1.0', commit: second });
  expect(await computer().code('tween')).toContain('1.1.0');
  expect(await computer().code('tween', other)).toBe('shared v1.0.0');
  expect(readRegistry().packages).toEqual({ tween: folder });
  expect(computer().trashed).toEqual([]);

  // On another computer, there is no such copy, and the project only has the name of the version.
  writeFileSync(registryFile(), JSON.stringify({ version: 1, packages: {} }));
  expect(await computer().item('tween', other)).toMatchObject({ available: false });
  await computer().change({ action: 'use', name: 'tween', version: null }, other);
  expect(computer().links(other)['tween']).toMatchObject({ version: 'v1.0.0', commit: first });
});

it('links a folder of this computer without a version, as before', async () => {
  computer().chosenFolder = computer().project('My Tween');
  write(computer().chosenFolder!, { 'index.js': 'mine' });
  await computer().change({ action: 'register', name: 'tween' });
  await change('add');
  expect(computer().links()).toEqual({ tween: { source: 'local' } });
  expect(await computer().code('tween')).toBe('mine');
});

it('also links a folder of this computer if the package is online', async () => {
  await list();
  computer().chosenFolder = computer().project('My Tween');
  write(computer().chosenFolder!, { 'index.js': 'mine' });
  await change('locate');
  await change('add');
  expect(computer().links()).toEqual({ tween: { source: 'local' } });
  const other = computer().project('other');
  await computer().change({ action: 'add', name: 'tween', version: 'v1.0.0' }, other);
  expect(await computer().code('tween', other)).toContain('1.0.0');
  expect(await computer().code('tween')).toBe('mine');
});

it('gives a game the newer code that knows versions, and asks if someone changed it', async () => {
  await list();
  const helper = join(computer().game, 'easel-packages.mjs');
  writeFileSync(helper, '// mine');
  computer().answer = 1; // cancel
  expect(await change('add')).toBeNull();
  expect(readFileSync(helper, 'utf8')).toBe('// mine');
  expect(existsSync(join(computer().game, '.easel/packages.json'))).toBe(false);
  computer().answer = 0;
  await change('add');
  expect(computer().questions.at(-1)!.detail).toContain('• easel-packages.mjs');
  expect(computer().trashed).toEqual([helper]);
  expect(readFileSync(helper, 'utf8')).toBe(packageHelper);
});
