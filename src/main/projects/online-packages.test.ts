import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CatalogPackage, PackageChange } from '../../shared/packages';
import { changePackage, isPackageChange } from '../package-actions';
import { downloadsFolder, suggestName } from './online-packages';
import { packageCatalog } from './package-catalog';
import { readPackageImage } from './read-asset';
import { repositoryUrl } from './repository-url';
import { packageManifest, readRegistry, registryFile } from './template/easel-packages.mjs';

// Each step starts Git a few times, which is slow on some computers.
vi.setConfig({ testTimeout: 60_000 });

const URL = 'https://packages.test/tween-kit';

let root: string;
let game: string;
let remote: string;
let trashed: string[];

beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'easel-online-'));
  game = join(root, 'game');
  remote = join(root, 'remotes', 'tween-kit');
  trashed = [];
  mkdirSync(game);
  mkdirSync(remote, { recursive: true });
  vi.stubEnv('EASEL_USER_DATA_DIR', join(root, 'user'));
  // Git reads the repositories of this test instead of a site.
  vi.stubEnv('GIT_CONFIG_COUNT', '1');
  vi.stubEnv('GIT_CONFIG_KEY_0', `url.${pathToFileURL(join(root, 'remotes')).href}/.insteadOf`);
  vi.stubEnv('GIT_CONFIG_VALUE_0', 'https://packages.test/');
  inRemote('init', '--quiet', '--initial-branch=main');
  // Like the large sites do.
  inRemote('config', 'uploadpack.allowFilter', 'true');
  inRemote('config', 'uploadpack.allowAnySHA1InWant', 'true');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

function inRemote(...args: string[]): string {
  const config = [
    'user.name=Test',
    'user.email=test@example.com',
    'commit.gpgsign=false',
    'core.autocrlf=false',
  ];
  const options = ['-C', remote, ...config.flatMap((setting) => ['-c', setting])];
  return execFileSync('git', [...options, ...args], { encoding: 'utf8' }).trim();
}

/** Changes files of the repository. A tag with a message is one with its own date. */
function publish(files: Record<string, string>, tag?: string): void {
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(remote, path)), { recursive: true });
    writeFileSync(join(remote, path), contents);
  }
  inRemote('add', '.');
  inRemote('commit', '--quiet', '-m', tag ?? 'Change');
  if (tag) inRemote('tag', '--no-sign', '-m', tag, tag);
}

function publishVersion(version: string): void {
  const info = {
    name: '@ada/tween',
    displayName: 'Easy Tween',
    version,
    thumbnail: 'art/a.png',
    screenshots: ['gone.png', { image: 'art/b.webp', caption: 'A slide' }],
  };
  publish(
    {
      'package.json': JSON.stringify(info),
      'art/a.png': `image ${version}`,
      'art/b.webp': `screenshot ${version}`,
      'index.js': `export const version = '${version}';`,
      'assets/data.json': '{}\n',
    },
    `v${version}`,
  );
}

const askAboutEditor = () => Promise.reject(new Error('Nobody asked'));

const change = (request: PackageChange, project = game) => {
  expect(isPackageChange(request)).toBe(true);
  return changePackage(request, {
    root: project,
    chooseFolder: () => Promise.resolve(null),
    askAboutEditor,
    trash: (path) => {
      trashed.push(path);
      renameSync(path, join(root, `trash-${trashed.length}`));
      return Promise.resolve();
    },
  });
};
const add = (name = '') => change({ action: 'add-url', url: URL, name });
const download = (version: string | null = null, project = game) =>
  change({ action: 'download', name: 'tween', version }, project);
const listed = async (project = game): Promise<CatalogPackage> =>
  (await packageCatalog(project)).find(({ name }) => name === 'tween')!;
const code = (): string =>
  readFileSync(join(readRegistry().packages['tween']!, 'index.js'), 'utf8');
const links = (): unknown =>
  (JSON.parse(readFileSync(join(game, packageManifest), 'utf8')) as { packages: unknown }).packages;

it('lists a repository with its versions and description before anything is downloaded', async () => {
  publishVersion('1.0.0');
  publishVersion('1.10.0');
  publishVersion('1.9.0');
  publishVersion('2.0.0-beta.1');
  inRemote('tag', 'not-a-version');
  publish({ 'package.json': '{}', 'scripts/new.js': '' });
  expect(await add()).toEqual({ name: 'tween' });
  const item = await listed();
  expect(item).toMatchObject({
    folder: null,
    linked: false,
    available: false,
    info: { title: 'Easy Tween', version: '1.10.0' },
    online: { url: URL, downloaded: null },
  });
  const versions = item.online!.versions;
  expect(versions.map((version) => version.name)).toEqual([
    'v2.0.0-beta.1',
    'v1.10.0',
    'v1.9.0',
    'v1.0.0',
    'main',
  ]);
  expect(versions.at(-1)).toMatchObject({ branch: true, commit: inRemote('rev-parse', 'HEAD') });
  expect(versions[1]!.commit).toBe(inRemote('rev-parse', 'v1.10.0^{commit}'));
  expect(Date.now() - Date.parse(versions[1]!.date)).toBeLessThan(600_000);
  const imageText = async (image: string): Promise<string> =>
    (await readPackageImage('tween', image)).text();
  const modified = expect.any(Number) as number;
  expect(item.info?.thumbnail).toEqual({ image: 'thumbnail.png', modified });
  expect(item.info?.screenshots).toEqual([
    { image: 'screenshot-1.webp', modified, caption: 'A slide' },
  ]);
  expect(await imageText('thumbnail.png')).toBe('image 1.10.0');
  expect(await imageText('screenshot-1.webp')).toBe('screenshot 1.10.0');
  expect(readdirSync(downloadsFolder())).toEqual(['tween']); // nothing temporary stays behind
  await expect(add()).rejects.toThrow(/listed already/);
  await expect(change({ action: 'add', name: 'tween' })).rejects.toThrow(/Download/);

  // The same version is not looked at twice, but a newer one is.
  await change({ action: 'check', names: ['tween'] });
  expect((await listed()).info).toEqual(item.info);
  publishVersion('1.11.0');
  await change({ action: 'check', names: ['tween'] });
  expect(await imageText('screenshot-1.webp')).toBe('screenshot 1.11.0');
});

it('downloads a version, links it, and replaces it by another one', async () => {
  publishVersion('1.0.0');
  publishVersion('1.1.0');
  await add();
  await download('v1.0.0');
  expect(code()).toContain('1.0.0');
  const first = readRegistry().packages['tween']!;
  expect(readdirSync(first).sort()).toEqual(['art', 'assets', 'index.js', 'package.json']);
  expect(readFileSync(join(first, 'assets/data.json'), 'utf8')).toBe('{}\n');
  await change({ action: 'add', name: 'tween' });
  expect(links()).toEqual({ tween: { source: 'local', url: URL, version: 'v1.0.0' } });

  publishVersion('1.2.0');
  await change({ action: 'check', names: ['tween'] });
  expect((await listed()).online!.versions[0]!.name).toBe('v1.2.0');
  expect(await download()).toEqual({ name: 'tween', warning: undefined });
  expect(code()).toContain('1.2.0');
  expect(trashed).toEqual([first]);
  expect(links()).toEqual({ tween: { source: 'local', url: URL, version: 'v1.2.0' } });
  expect(await listed()).toMatchObject({
    available: true,
    usedVersion: 'v1.2.0',
    info: { version: '1.2.0' },
    online: { downloaded: { name: 'v1.2.0' } },
  });

  await expect(download('v9.0.0')).rejects.toThrow(/no version v9.0.0/);
  await expect(change({ action: 'unregister', name: 'tween' })).rejects.toThrow(/Remove/);
  await change({ action: 'remove', name: 'tween' });
  await change({ action: 'unregister', name: 'tween' });
  expect(await packageCatalog(game)).toEqual([]);
  expect(readdirSync(downloadsFolder())).toEqual([]);
});

it('downloads the latest changes of a repository without versions', async () => {
  publish({ 'index.js': 'first' });
  inRemote('config', 'uploadpack.allowFilter', 'false');
  await add('tween');
  await download();
  publish({ 'index.js': 'second' });
  await download('main');
  expect(code()).toBe('second');
  const { online } = await listed();
  expect(online!.downloaded).toEqual(online!.versions[0]);
  expect(online!.downloaded!.commit).toBe(inRemote('rev-parse', 'HEAD'));
});

it('downloads what a project from another computer was made with', async () => {
  publishVersion('1.0.0');
  publishVersion('1.1.0');
  mkdirSync(join(game, '.easel'));
  const packages = { tween: { source: 'local', url: URL, version: 'v1.0.0' } };
  writeFileSync(join(game, packageManifest), JSON.stringify({ version: 1, packages }));
  expect(await listed()).toMatchObject({
    linked: true,
    available: false,
    usedVersion: 'v1.0.0',
    online: { url: URL, versions: [], checked: null, downloaded: null },
  });
  await download('v1.0.0');
  expect(code()).toContain('1.0.0');
  expect((await listed()).online!.versions).toHaveLength(3);
});

it('remembers the version that each project was last used with', async () => {
  publishVersion('1.0.0');
  await add();
  await download();
  const other = join(root, 'other');
  mkdirSync(other);
  for (const project of [game, other]) await change({ action: 'add', name: 'tween' }, project);
  publishVersion('1.1.0');
  await change({ action: 'check', names: ['tween'] });
  await download();
  expect((await listed()).usedVersion).toBe('v1.1.0');
  expect((await listed(other)).usedVersion).toBe('v1.0.0');
  await change({ action: 'add', name: 'tween' }, other);
  expect((await listed(other)).usedVersion).toBe('v1.1.0');
});

it('leaves everything as it was when a download fails', async () => {
  publishVersion('1.0.0');
  await add();
  await download();
  const before = readFileSync(registryFile(), 'utf8');
  renameSync(remote, `${remote}-gone`);
  await expect(download('v1.0.0')).rejects.toThrow(/repository/i);
  expect(readFileSync(registryFile(), 'utf8')).toBe(before);
  expect(code()).toContain('1.0.0');
  expect(readdirSync(join(downloadsFolder(), 'tween'))).toHaveLength(2);
  expect(trashed).toEqual([]);
});

it('keeps a folder that the user chose, also when a download takes its place', async () => {
  publishVersion('1.0.0');
  await add();
  const own = join(root, 'my tween');
  mkdirSync(join(own, 'scripts'), { recursive: true });
  const located = await changePackage(
    { action: 'locate', name: 'tween' },
    { root: game, chooseFolder: () => Promise.resolve(own), trash: vi.fn(), askAboutEditor },
  );
  expect(located).toEqual({ name: 'tween' });
  expect(await listed()).toMatchObject({ folder: own, online: { downloaded: null } });
  await download();
  expect(existsSync(own)).toBe(true);
  expect(trashed).toEqual([]);
});

it('refuses repositories that are empty or no package', async () => {
  await expect(add()).rejects.toThrow(/empty/);
  publish({ 'README.md': 'Hello' });
  await expect(add()).rejects.toThrow(/not a package/);
  expect(await packageCatalog(game)).toEqual([]);
});

it('takes the name of a registered folder from its package.json', async () => {
  const folder = join(root, 'Some Folder');
  mkdirSync(folder);
  writeFileSync(join(folder, 'package.json'), '{ "name": "sparks" }');
  const host = {
    root: game,
    chooseFolder: () => Promise.resolve(folder),
    trash: vi.fn(),
    askAboutEditor,
  };
  expect(await changePackage({ action: 'register', name: '' }, host)).toEqual({ name: 'sparks' });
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
