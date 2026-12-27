import { readdirSync } from 'node:fs';
import { beforeEach, expect, it } from 'vitest';
import type { CatalogPackage } from '../../shared/packages';
import { suggestName } from './online-packages';
import { packageCatalog } from './package-catalog';
import { TestRepository, useTestComputer, write } from './packages.test-helpers';
import { readPackageImage } from './read-asset';
import { downloadsFolder } from './repositories';
import { repositoryUrl } from './repository-url';

const computer = useTestComputer();
let remote: TestRepository;
beforeEach(() => {
  remote = new TestRepository(computer(), 'tween-kit');
});

function publishVersion(version: string): void {
  const info = {
    name: '@ada/tween',
    displayName: 'Easy Tween',
    version,
    thumbnail: 'art/a.png',
    screenshots: ['gone.png', { image: 'art/b.webp', caption: 'A slide' }],
  };
  remote.publish(
    {
      'package.json': JSON.stringify(info),
      'art/a.png': `image ${version}`,
      'art/b.webp': `screenshot ${version}`,
      'index.js': `export const version = '${version}';`,
    },
    `v${version}`,
  );
}

const add = (name = '') => computer().change({ action: 'add-url', url: remote.url, name });
const check = () => computer().change({ action: 'check', names: ['tween'] });
const listed = (): Promise<CatalogPackage> => computer().item('tween');
const imageText = async (image: string): Promise<string> =>
  (await readPackageImage(computer().game, 'tween', image)).text();

it('lists a repository with its versions and description before anything is downloaded', async () => {
  publishVersion('1.0.0');
  publishVersion('1.10.0');
  publishVersion('1.9.0');
  publishVersion('2.0.0-beta.1');
  remote.git('tag', 'not-a-version');
  remote.publish({ 'package.json': '{}', 'scripts/unfinished.js': '' });
  expect(await add()).toEqual({ name: 'tween' });
  const item = await listed();
  expect(item).toMatchObject({
    folder: null,
    linked: false,
    available: false,
    info: { title: 'Easy Tween', version: '1.10.0' },
    online: { url: remote.url, downloaded: null },
    versionsHere: [],
  });
  const versions = item.online!.versions;
  const names = versions.map((version) => version.name);
  expect(names).toEqual(['v2.0.0-beta.1', 'v1.10.0', 'v1.9.0', 'v1.0.0']);
  expect(versions[1]!.commit).toBe(remote.git('rev-parse', 'v1.10.0^{commit}'));
  expect(Date.now() - Date.parse(versions[1]!.date)).toBeLessThan(600_000);
  const modified = expect.any(Number) as number;
  expect(item.info?.thumbnail).toEqual({ image: 'thumbnail.png', modified });
  expect(item.info?.screenshots).toEqual([
    { image: 'screenshot-1.webp', modified, caption: 'A slide' },
  ]);
  expect(await imageText('thumbnail.png')).toBe('image 1.10.0');
  expect(await imageText('screenshot-1.webp')).toBe('screenshot 1.10.0');
  expect(readdirSync(downloadsFolder())).toEqual(['tween']); // nothing temporary stays behind
  await expect(add()).rejects.toThrow(/listed already/);
});

it('reads what is new from the newest version, also for a project with an older one', async () => {
  const first = { version: '1.0.0', notes: 'The first.' };
  remote.publish({ 'CHANGELOG.md': '## 1.0.0\nThe first.' });
  publishVersion('1.0.0');
  await add();
  await computer().change({ action: 'add', name: 'tween' });
  expect((await listed()).changelog).toEqual([first]);
  remote.publish({ 'CHANGELOG.md': '## 1.1.0\n- Shakes\n## 1.0.0\nThe first.' });
  publishVersion('1.1.0');
  await check();
  const item = await listed();
  expect(item.online!.downloaded!.name).toBe('v1.0.0');
  expect(item.changelog).toEqual([{ version: '1.1.0', notes: '- Shakes' }, first]);

  // A folder of the user can have versions that are not published yet.
  const folder = computer().project('mine');
  write(folder, { 'index.js': '', 'CHANGELOG.md': '## 1.2.0\nMine.' });
  computer().chosenFolder = folder;
  await computer().change({ action: 'use-folder', name: 'tween' });
  expect((await listed()).changelog).toEqual([{ version: '1.2.0', notes: 'Mine.' }]);
});

it('looks at a newer version again, and takes the package off the list', async () => {
  publishVersion('1.0.0');
  await add();
  const { info } = await listed();
  await check();
  expect((await listed()).info).toEqual(info);
  publishVersion('1.1.0');
  await check();
  expect(await imageText('screenshot-1.webp')).toBe('screenshot 1.1.0');
  await computer().change({ action: 'unregister', name: 'tween' });
  expect(await packageCatalog(computer().game)).toEqual([]);
  expect(readdirSync(downloadsFolder())).toEqual([]);
});

it('refuses repositories that are empty, have no version or are no package', async () => {
  await expect(add()).rejects.toThrow(/empty/);
  remote.publish({ 'index.js': '' });
  await expect(add()).rejects.toThrow(/has no versions yet/);
  remote.git('rm', '--quiet', 'index.js');
  remote.publish({ 'README.md': 'Hello' }, 'v1.0.0');
  await expect(add()).rejects.toThrow(/not a package/);
  expect(await packageCatalog(computer().game)).toEqual([]);
});

it('takes the name of a registered folder from its package.json', async () => {
  const folder = computer().project('Some Folder');
  write(folder, { 'package.json': '{ "name": "sparks" }' });
  computer().chosenFolder = folder;
  const registered = await computer().change({ action: 'register', name: '' });
  expect(registered).toEqual({ name: 'sparks' });
  expect(suggestName({ name: 'vue' }, 'C:/My Effects 2.0')).toBe('my-effects-2-0');
  expect(() => suggestName({}, '123')).toThrow(/Enter a name/);
});

it('only takes https addresses of whole repositories, without passwords', () => {
  for (const address of [
    'github.com/ada/tween',
    ' https://github.com/ada/tween.git/ ',
    'https://www.github.com/ada/tween',
  ]) {
    expect(repositoryUrl(address)).toBe('https://github.com/ada/tween');
  }
  expect(repositoryUrl('https://gitlab.com/a/b/c.git')).toBe('https://gitlab.com/a/b/c.git');
  for (const address of [
    '',
    'tween',
    'http://github.com/ada/tween',
    'file:///C:/tween',
    'ext::sh -c whoami',
    '--upload-pack=whoami',
    'git@github.com:ada/tween.git',
    'https://github.com/ada',
    'https://github.com/ada/tween/tree/main/packages',
    'https://example.com/tween?x=1',
  ]) {
    expect(() => repositoryUrl(address), address).toThrow(/https address/);
  }
  expect(() => repositoryUrl('https://ada:secret@github.com/ada/tween')).toThrow(/password/);
});
