import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ProjectSettings } from '../projects/settings';
import { readBuildState, rememberBuild, shownPath, type BuildProject } from './build-actions';

const MAIN = 'public/scenes/Main.scene.json';
const LEVEL = 'public/scenes/Level.scene.json';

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
    scenes: [LEVEL, MAIN],
    excludedScenes: [],
    startScene: MAIN,
    format: 'folder',
    destinations: { folder: 'dist', zip: 'build/my-game.zip' },
  });
});

it('remembers the choices for everyone, and follows scenes that move', async () => {
  project.settings.setStartScene(MAIN);
  await rememberBuild(project, {
    scenes: [LEVEL],
    startScene: LEVEL,
    format: 'zip',
    destination: 'anywhere.zip',
  });
  expect(shared()).toEqual({
    startScene: MAIN,
    build: { excludedScenes: [MAIN], startScene: LEVEL, format: 'zip' },
  });
  expect(await readBuildState(project)).toMatchObject({
    excludedScenes: [MAIN],
    startScene: LEVEL,
    format: 'zip',
  });

  project.settings.followMoves([{ from: 'scenes', to: 'levels' }]);
  expect(shared()).toEqual({
    startScene: 'public/levels/Main.scene.json',
    build: {
      excludedScenes: ['public/levels/Main.scene.json'],
      startScene: 'public/levels/Level.scene.json',
      format: 'zip',
    },
  });
});

it('shows paths in the project relative to it', () => {
  expect(shownPath(root, join(root, 'build', 'web'))).toBe('build/web');
  expect(shownPath(root, root)).toBe(root);
  const outside = resolve(root, '..', 'site');
  expect(shownPath(root, outside)).toBe(outside);
});
