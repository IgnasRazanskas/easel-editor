import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { BuildOptions } from '../../shared/build';
import { ProjectSettings } from '../projects/settings';
import {
  formatsOf,
  isBuildOptions,
  readBuildState,
  rememberBuild,
  shownPath,
  type BuildProject,
} from './build-actions';

const MAIN = 'public/scenes/Main.scene.json';
const LEVEL = 'public/scenes/Level.scene.json';
const VERSION = { version: '0.0.1', overwrite: false };
const WINDOWS = formatsOf('win32');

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
  expect(await readBuildState(project, WINDOWS)).toEqual({
    lastVersion: null,
    builds: [],
    scenes: [LEVEL, MAIN],
    excludedScenes: [],
    startScene: MAIN,
    format: 'folder',
    formats: ['folder', 'zip', 'windows'],
    minify: true,
    destinations: { folder: 'dist', zip: 'build/my-game.zip', windows: 'build/windows/My Game' },
    steps: {},
  });
});

it('remembers steps of packages, also of those that are missing now', async () => {
  const step = (key: string, depth: number): BuildOptions['steps'][number] => ({
    ...{
      key,
      title: 'List',
      isOn: false,
      options: { depth },
      destination: 'build/list',
      app: null,
    },
  });
  const options = { startScene: MAIN, format: 'folder', minify: true } as const;
  const build = { ...VERSION, ...options, scenes: [MAIN, LEVEL], destination: 'dist' };
  await rememberBuild(project, { ...build, steps: [step('trees/list', 1), step('maps/a', 2)] });
  await rememberBuild(project, { ...build, steps: [step('trees/list', 3)] });
  const steps = {
    'trees/list': { isOn: false, options: { depth: 3 } },
    'maps/a': { isOn: false, options: { depth: 2 } },
  };
  // Where they go is up to each user.
  expect(shared()).toMatchObject({ build: { steps } });
  expect((await readBuildState(project, WINDOWS)).steps).toEqual(steps);
});

it('checks what the dialog asks for', () => {
  const choices = { scenes: [MAIN], startScene: MAIN, format: 'folder', destination: 'dist' };
  const build = { ...VERSION, ...choices, minify: false, steps: [] };
  expect(isBuildOptions({ ...VERSION, ...choices }, WINDOWS)).toBe(false);
  expect(isBuildOptions({ ...build, version: '../1.0.0' }, WINDOWS)).toBe(false);
  expect(isBuildOptions(build, WINDOWS)).toBe(true);
  const app = { ...build, format: 'windows' };
  expect(isBuildOptions(app, WINDOWS)).toBe(true);
  expect(isBuildOptions(app, formatsOf('linux'))).toBe(false);
  const step = {
    ...{ key: 'trees/list', title: 'List', isOn: true, options: {}, destination: null, app: null },
  };
  const program = { program: 'trees-server', args: ['--port', '{port}'] };
  const withStep = (change: object): boolean =>
    isBuildOptions({ ...build, steps: [{ ...step, ...change }] }, WINDOWS);
  expect(withStep({ options: { depth: 1 } })).toBe(true);
  expect(withStep({ app: program })).toBe(true);
  // The key is part of a path.
  const wrong: object[] = [
    { key: '../list' },
    { key: 'trees/../..' },
    { destination: '' },
    { options: 1 },
  ];
  // Nor can a program be one of somewhere else.
  wrong.push(
    { app: { ...program, program: '../trees' } },
    { app: program, destination: 'build/a' },
  );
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
  expect(await readBuildState(project, WINDOWS)).toMatchObject({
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

it('starts with a web build if this computer cannot make the last app again', async () => {
  project.settings.setBuild({ format: 'windows' });
  expect((await readBuildState(project, WINDOWS)).format).toBe('windows');
  expect((await readBuildState(project, formatsOf('linux'))).format).toBe('folder');
});

it('shows paths in the project relative to it', () => {
  expect(shownPath(root, join(root, 'build', 'web'))).toBe('build/web');
  expect(shownPath(root, root)).toBe(root);
  const outside = resolve(root, '..', 'site');
  expect(shownPath(root, outside)).toBe(outside);
});
