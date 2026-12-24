import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { BuildOptions } from '../../shared/build';
import { ProjectSettings } from '../projects/settings';
import {
  isBuildOptions,
  readBuildState,
  rememberBuild,
  shownPath,
  type BuildProject,
} from './build-actions';

const MAIN = 'public/scenes/Main.scene.json';
const LEVEL = 'public/scenes/Level.scene.json';
const VERSION = { version: '0.0.1', overwrite: false };

let root: string;
let project: BuildProject;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-build-actions-'));
  project = { project: { path: root, name: 'My Game' }, settings: new ProjectSettings(root) };
  mkdirSync(join(root, 'public/scenes'), { recursive: true });
  writeFileSync(join(root, MAIN), '{}');
  writeFileSync(join(root, LEVEL), '{}');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const shared = (): unknown => JSON.parse(readFileSync(join(root, '.easel/project.json'), 'utf8'));

it('starts with every scene, the main one, and folders of the project', async () => {
  expect(await readBuildState(project)).toEqual({
    lastVersion: null,
    builds: [],
    scenes: [LEVEL, MAIN],
    excludedScenes: [],
    startScene: MAIN,
    format: 'folder',
    minify: true,
    server: null,
    destinations: { folder: 'dist', zip: 'build/my-game.zip', server: 'build/server' },
    steps: {},
  });
});

it('remembers steps of packages, also of those that are missing now', async () => {
  const step = (key: string, depth: number): BuildOptions['steps'][number] => ({
    ...{ key, title: 'List', isOn: false, options: { depth }, destination: 'build/list' },
  });
  const options = { startScene: MAIN, format: 'folder', minify: true, server: null } as const;
  const build = { ...VERSION, ...options, scenes: [MAIN, LEVEL], destination: 'dist' };
  await rememberBuild(project, { ...build, steps: [step('trees/list', 1), step('maps/a', 2)] });
  await rememberBuild(project, { ...build, steps: [step('trees/list', 3)] });
  const steps = {
    'trees/list': { isOn: false, options: { depth: 3 } },
    'maps/a': { isOn: false, options: { depth: 2 } },
  };
  // Where they go is up to each user.
  expect(shared()).toMatchObject({ build: { steps } });
  expect((await readBuildState(project)).steps).toEqual(steps);
});

it('includes the server of a multiplayer game until it is left out', async () => {
  mkdirSync(join(root, 'server/crates/easel-net'), { recursive: true });
  expect((await readBuildState(project)).server).toMatchObject({ isIncluded: true });
  const options = { startScene: MAIN, format: 'folder', minify: true, server: null } as const;
  const build = { ...VERSION, ...options, scenes: [MAIN, LEVEL], destination: 'dist', steps: [] };
  await rememberBuild(project, build);
  expect(shared()).toMatchObject({ build: { server: false } });
  expect((await readBuildState(project)).server).toMatchObject({ isIncluded: false });
});

it('checks what the dialog asks for', () => {
  const choices = { scenes: [MAIN], startScene: MAIN, format: 'folder', destination: 'dist' };
  const build = { ...VERSION, ...choices, minify: false, steps: [] };
  expect(isBuildOptions({ ...VERSION, ...choices, server: null })).toBe(false);
  expect(isBuildOptions({ ...build, server: null, version: '../1.0.0' })).toBe(false);
  expect(isBuildOptions({ ...build, server: null })).toBe(true);
  expect(isBuildOptions({ ...build, server: { destination: 'build/server' } })).toBe(true);
  for (const server of [undefined, true, {}, { destination: ' ' }]) {
    expect(isBuildOptions({ ...build, server })).toBe(false);
  }
  const step = { key: 'trees/list', title: 'List', isOn: true, options: {}, destination: null };
  const withStep = (change: object): boolean =>
    isBuildOptions({ ...build, server: null, steps: [{ ...step, ...change }] });
  expect(withStep({ options: { depth: 1 } })).toBe(true);
  // The key is part of a path.
  const wrong = [{ key: '../list' }, { key: 'trees/../..' }, { destination: '' }, { options: 1 }];
  for (const change of wrong) expect(withStep(change), JSON.stringify(change)).toBe(false);
});

it('remembers the choices for everyone, and follows scenes that move', async () => {
  project.settings.setStartScene(MAIN);
  project.settings.setBuild({ version: '1.2.3' });
  await rememberBuild(project, {
    ...VERSION,
    scenes: [LEVEL],
    startScene: LEVEL,
    format: 'zip',
    destination: 'anywhere.zip',
    server: null,
    minify: false,
    steps: [],
  });
  expect(shared()).toEqual({
    startScene: MAIN,
    // The version is that of the last build that succeeded.
    build: {
      excludedScenes: [MAIN],
      startScene: LEVEL,
      format: 'zip',
      minify: false,
      version: '1.2.3',
    },
  });
  expect(await readBuildState(project)).toMatchObject({
    lastVersion: '1.2.3',
    excludedScenes: [MAIN],
    startScene: LEVEL,
    format: 'zip',
    minify: false,
  });

  project.settings.followMoves([{ from: 'scenes', to: 'levels' }]);
  expect(shared()).toEqual({
    startScene: 'public/levels/Main.scene.json',
    build: {
      excludedScenes: ['public/levels/Main.scene.json'],
      startScene: 'public/levels/Level.scene.json',
      format: 'zip',
      minify: false,
      version: '1.2.3',
    },
  });
});

it('shows paths in the project relative to it', () => {
  expect(shownPath(root, join(root, 'build', 'web'))).toBe('build/web');
  expect(shownPath(root, root)).toBe(root);
  const outside = resolve(root, '..', 'site');
  expect(shownPath(root, outside)).toBe(outside);
});
