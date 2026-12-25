import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { isVersion, nextVersion, type StoredBuild } from '../../shared/build';
import { findBuild, readBuilds, removeBuild, storeBuild, storedBuildFolder } from './build-history';

let root: string;
const builds = (): string => join(root, '.easel/builds');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-build-history-'));
  mkdirSync(join(root, 'built/game'), { recursive: true });
  writeFileSync(join(root, 'built/game/file.txt'), 'game');
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const details = (version: string, date: number): StoredBuild => ({
  version,
  date,
  minified: true,
  scenes: ['scenes/Main.scene.json'],
  startScene: 'scenes/Main.scene.json',
  game: { files: 1, bytes: 4 },
  steps: [{ key: 'trees/list', title: 'Trees', files: 1, bytes: 4, details: 'Oaks' }],
});
type Keep = () => Promise<void>;
function store(build: StoredBuild, place = (keep: Keep): Promise<void> => keep()): Promise<void> {
  const parts = {
    game: join(root, 'built/game'),
    steps: build.steps.map(({ key }) => ({ key, folder: join(root, 'built/game') })),
  };
  return storeBuild(root, build, parts, place);
}

it('keeps builds out of Git, the newest first', async () => {
  expect(await readBuilds(root)).toEqual([]);
  const first = details('0.0.9', 1000);
  const second = { ...details('0.0.10', 2000), steps: [] };
  await store(first);
  await store(second);
  expect(await readBuilds(root)).toEqual([second, first]);
  expect(readFileSync(join(builds(), '.gitignore'), 'utf8')).toBe('*\n');
  expect(readFileSync(join(builds(), '0.0.9/steps/trees/list/file.txt'), 'utf8')).toBe('game');
  expect(existsSync(join(builds(), '0.0.10/steps'))).toBe(false);
});

it('replaces a build only once the new one is placed', async () => {
  await store(details('1.0.0', 1000));
  writeFileSync(join(builds(), '1.0.0/game/old.txt'), '');
  const fail = (): Promise<void> => Promise.reject(new Error('no space'));
  await expect(store(details('1.0.0', 2000), fail)).rejects.toThrow('no space');
  expect((await findBuild(root, '1.0.0'))!.date).toBe(1000);
  expect(existsSync(join(builds(), '1.0.0/game/old.txt'))).toBe(true);

  await store(details('1.0.0', 3000));
  expect((await findBuild(root, '1.0.0'))!.date).toBe(3000);
  expect(existsSync(join(builds(), '1.0.0/game/old.txt'))).toBe(false);
  expect(readdirSync(builds()).sort()).toEqual(['.gitignore', '1.0.0']);
});

it('deletes builds, and nothing that is not one', async () => {
  await store(details('1.0.0', 1000));
  await removeBuild(root, '1.0.0');
  await removeBuild(root, '1.0.0');
  expect(readdirSync(builds())).toEqual(['.gitignore']);
  for (const name of ['', '..', '../chats', '1.0', '1.0.0/..', '01.0.0']) {
    await expect(removeBuild(root, name), name).rejects.toThrow('not a version');
    expect(() => storedBuildFolder(root, name)).toThrow('not a version');
  }
});

it('leaves out what is damaged, and parts that are gone', async () => {
  await store(details('1.0.0', 1000));
  mkdirSync(join(builds(), '2.0.0'));
  for (const part of ['game', 'steps']) rmSync(join(builds(), '1.0.0', part), { recursive: true });
  expect(await readBuilds(root)).toMatchObject([{ version: '1.0.0', game: null, steps: [] }]);
});

it('shows what Easel once built itself as a step of the package that does it now', async () => {
  await store({ ...details('1.0.0', 1000), steps: [] });
  const file = join(builds(), '1.0.0/build.json');
  const old = JSON.parse(readFileSync(file, 'utf8')) as object;
  writeFileSync(file, JSON.stringify({ ...old, server: { bytes: 6, systems: ['Linux'] } }));
  expect((await findBuild(root, '1.0.0'))!.steps).toEqual([]);
  mkdirSync(join(builds(), '1.0.0/server'));
  const about = { title: 'Multiplayer server', files: 0, bytes: 6, details: 'For Linux' };
  expect((await findBuild(root, '1.0.0'))!.steps).toEqual([{ key: 'easel-net/server', ...about }]);
});

it('counts versions up', () => {
  expect(nextVersion(null, 'patch', [])).toBe('0.0.1');
  expect(nextVersion('1.2.9', 'patch', ['1.2.10'])).toBe('1.2.11');
  expect(nextVersion('1.2.9', 'minor', ['1.3.0'])).toBe('1.4.0');
  expect(nextVersion('1.2.9', 'major', [])).toBe('2.0.0');
  expect(['1.2.3', '0.0.0', '1.2', 'v1.2.3', '1.2.3-a', '1.02.3'].map(isVersion)).toEqual([
    true,
    true,
    false,
    false,
    false,
    false,
  ]);
});
