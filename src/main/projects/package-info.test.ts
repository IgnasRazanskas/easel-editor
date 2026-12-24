import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { packageImageOf, packageImageUrl } from '../../shared/asset-url';
import { packageImage, readPackageInfo } from './package-info';
import { registerPackage } from './packages';
import { link } from './packages.test-helpers';
import { readPackageImage } from './read-asset';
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

it('reads what a package says about itself, with the images that exist', () => {
  const modified = expect.any(Number) as number;
  mkdirSync(join(folder, 'images'), { recursive: true });
  expect(readPackageInfo(folder)).toBeUndefined();
  writeFileSync(join(folder, 'images/cover.webp'), 'cover');
  writeFileSync(join(folder, 'thumbnail.png'), 'default');
  describePackage({
    displayName: ' Easy Tween ',
    description: 'Moves things.',
    version: '1.2.0',
    author: { name: 'Ada', email: 'ada@example.com' },
    keywords: ['Motion'],
    thumbnail: 'images/cover.webp',
    screenshots: ['gone.png', { image: './thumbnail.png', caption: 'A slide' }],
  });
  expect(readPackageInfo(folder)).toEqual({
    title: 'Easy Tween',
    description: 'Moves things.',
    version: '1.2.0',
    author: 'Ada',
    keywords: ['motion'],
    thumbnail: { image: 'images/cover.webp', modified },
    screenshots: [{ image: 'thumbnail.png', modified, caption: 'A slide' }],
  });

  describePackage({ displayName: 5, description: '', author: 'Ada' });
  expect(readPackageInfo(folder)).toEqual({
    author: 'Ada',
    thumbnail: { image: 'thumbnail.png', modified },
  });
});

it('only shows images that are inside the package', () => {
  mkdirSync(folder);
  writeFileSync(join(root, 'secret.png'), 'secret');
  writeFileSync(join(folder, 'index.js'), 'code');
  for (const image of ['../secret.png', join(root, 'secret.png'), 'index.js', 'gone.png']) {
    describePackage({ thumbnail: image, screenshots: [image] });
    expect(readPackageInfo(folder), image).toBeUndefined();
    expect(packageImage(folder, image), image).toBeNull();
  }
});

it('describes the packages of a project, and serves their images by name', async () => {
  const game = join(root, 'game');
  mkdirSync(game);
  registerPackage(game, 'tween-kit', folder, 'create');
  await link(game, 'tween-kit');
  const session = new ProjectSession({ path: game, name: 'game' });
  expect((await session.contents()).packages).toMatchObject([
    { name: 'tween-kit', info: { title: 'Tween Kit', version: '0.1.0' } },
  ]);
  const shown = { image: 'images/a b.png', modified: 5 };
  expect((await readPackageImage(game, 'tween-kit', shown.image)).ok).toBe(false);
  mkdirSync(join(folder, 'images'));
  writeFileSync(join(folder, shown.image), 'pixels');
  const url = packageImageUrl('tween-kit', shown);
  const { name, image } = packageImageOf(url)!;
  const response = await readPackageImage(game, name, image);
  expect(response.headers.get('Content-Type')).toBe('image/png');
  expect(await response.text()).toBe('pixels');
  expect((await readPackageImage(game, '../tween-kit', image)).ok).toBe(false);

  // A mistake in the description does not take the package away.
  writeFileSync(join(folder, 'package.json'), '{');
  const contents = (await session.refresh())!;
  expect(contents.problems).toEqual([expect.stringContaining('package.json is not valid JSON')]);
  expect(contents.folders).toContain('__packages/tween-kit/scripts');
});
