import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { packageOfThumbnail, packageThumbnailUrl } from '../../shared/asset-url';
import { packageThumbnail, readPackageInfo } from './package-info';
import { linkPackage, registerPackage } from './packages';
import { readThumbnail } from './read-asset';
import { ProjectSession } from './session';

let root: string;
let folder: string;

beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'easel-package-info-'));
  vi.stubEnv('EASEL_USER_DATA_DIR', join(root, 'registry'));
  folder = join(root, 'tween');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

const describePackage = (info: unknown): void =>
  writeFileSync(join(folder, 'package.json'), '\uFEFF' + JSON.stringify(info));

it('reads the title, description, version, author and image of a package', () => {
  mkdirSync(join(folder, 'images'), { recursive: true });
  expect(readPackageInfo(folder)).toBeUndefined();
  writeFileSync(join(folder, 'images/cover.webp'), 'cover');
  writeFileSync(join(folder, 'thumbnail.png'), 'default');
  describePackage({
    displayName: ' Easy Tween ',
    description: 'Moves things.',
    version: '1.2.0',
    author: { name: 'Ada', email: 'ada@example.com' },
    thumbnail: 'images/cover.webp',
  });
  expect(readPackageInfo(folder)).toEqual({
    title: 'Easy Tween',
    description: 'Moves things.',
    version: '1.2.0',
    author: 'Ada',
    thumbnail: expect.any(Number) as number,
  });
  expect(packageThumbnail(folder)).toBe(join(folder, 'images/cover.webp'));

  describePackage({ displayName: 5, description: '', author: 'Ada' });
  expect(readPackageInfo(folder)).toEqual({
    author: 'Ada',
    thumbnail: expect.any(Number) as number,
  });
  expect(packageThumbnail(folder)).toBe(join(folder, 'thumbnail.png'));
});

it('only shows images that are inside the package', () => {
  mkdirSync(folder);
  writeFileSync(join(root, 'secret.png'), 'secret');
  writeFileSync(join(folder, 'index.js'), 'code');
  for (const thumbnail of ['../secret.png', join(root, 'secret.png'), 'index.js', 'gone.png']) {
    describePackage({ thumbnail });
    expect(packageThumbnail(folder), thumbnail).toBeNull();
  }
});

it('describes the packages of a project, and serves their images by name', async () => {
  const game = join(root, 'game');
  mkdirSync(game);
  registerPackage(game, 'tween-kit', folder, 'create');
  linkPackage(game, 'tween-kit', true);
  const session = new ProjectSession({ path: game, name: 'game' });
  expect((await session.contents()).packages).toMatchObject([
    { name: 'tween-kit', info: { title: 'Tween Kit', version: '0.1.0' } },
  ]);
  expect((await readThumbnail('tween-kit')).ok).toBe(false);
  writeFileSync(join(folder, 'thumbnail.png'), 'pixels');
  const url = packageThumbnailUrl('tween-kit', 5);
  const response = await readThumbnail(packageOfThumbnail(url)!);
  expect(response.headers.get('Content-Type')).toBe('image/png');
  expect(await response.text()).toBe('pixels');
  expect((await readThumbnail('../tween-kit')).ok).toBe(false);

  // A mistake in the description does not take the package away.
  writeFileSync(join(folder, 'package.json'), '{');
  const contents = (await session.refresh())!;
  expect(contents.problems).toEqual([expect.stringContaining('package.json is not valid JSON')]);
  expect(contents.folders).toContain('__packages/tween-kit/scripts');
});
