import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProjectContents } from '../shared/project';
import {
  applySettingsChange,
  isSettingsChange,
  readSettings,
  type SettingsProject,
} from './app-settings';
import { savePreferences } from './preferences';
import { ProjectSettings } from './projects/settings';

let folder: string;
let preferences: string;
let project: string;
let open: SettingsProject;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'easel-app-settings-'));
  preferences = join(folder, 'user-data', 'preferences.json');
  project = join(folder, 'Rocket');
  mkdirSync(project);
  const paths = ['public/scenes/Main.scene.json', 'public/levels/A.scene.json', 'public/a.png'];
  const files = paths.map((path) => ({ path, size: 1, modified: 0 }));
  open = {
    project: { path: project, name: 'Rocket' },
    settings: new ProjectSettings(project),
    contents: () => Promise.resolve({ files } as ProjectContents),
  };
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

const readFile = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const projectFile = (): string => join(project, '.easel', 'project.json');

describe('readSettings', () => {
  it('has Visual Studio Code and the default start scene when nothing was chosen', async () => {
    const state = await readSettings(preferences, open);
    expect(state.codeEditor).toMatchObject({ value: '', command: 'code' });
    expect(state.project).toEqual({
      name: 'Rocket',
      path: project,
      startScene: null,
      defaultStartScene: 'public/scenes/Main.scene.json',
      scenes: ['public/levels/A.scene.json', 'public/scenes/Main.scene.json'],
    });
  });

  it('has no project in the launcher', async () => {
    expect((await readSettings(preferences, null)).project).toBeNull();
  });

  it('tells where the program of the editor is, or that it is not there', async () => {
    savePreferences(preferences, { codeEditor: process.execPath });
    expect((await readSettings(preferences, null)).codeEditor.found).toBe(process.execPath);
    savePreferences(preferences, { codeEditor: join(folder, 'gone.exe') });
    expect((await readSettings(preferences, null)).codeEditor.found).toBeNull();
  });
});

describe('applySettingsChange', () => {
  it('saves the code editor and keeps the rest of the preferences', () => {
    mkdirSync(join(folder, 'user-data'));
    writeFileSync(preferences, JSON.stringify({ fromNewerEasel: 1 }));
    applySettingsChange(preferences, null, { kind: 'code-editor', value: ' cursor ' });
    expect(readFile(preferences)).toEqual({ fromNewerEasel: 1, codeEditor: 'cursor' });
    applySettingsChange(preferences, null, { kind: 'code-editor', value: '' });
    expect(readFile(preferences)).toEqual({ fromNewerEasel: 1 });
  });

  it('saves the look sensitivity in its range, and nothing for the default', async () => {
    const sensitivity = async () =>
      (await readSettings(preferences, null)).sceneView.lookSensitivity;
    expect(await sensitivity()).toBe(1);
    applySettingsChange(preferences, null, { kind: 'look-sensitivity', value: 0.45 });
    expect(readFile(preferences)).toEqual({ lookSensitivity: 0.45 });
    expect(await sensitivity()).toBe(0.45);
    applySettingsChange(preferences, null, { kind: 'look-sensitivity', value: 50 });
    expect(await sensitivity()).toBe(3);
    applySettingsChange(preferences, null, { kind: 'look-sensitivity', value: 1 });
    expect(readFile(preferences)).toEqual({});
    writeFileSync(preferences, JSON.stringify({ lookSensitivity: 'fast' }));
    expect(await sensitivity()).toBe(1);
  });

  it('saves only that drawing less in the background is off, as it is on by default', async () => {
    const drawsLess = async () =>
      (await readSettings(preferences, null)).sceneView.drawLessInBackground;
    expect(await drawsLess()).toBe(true);
    applySettingsChange(preferences, null, { kind: 'draw-less-in-background', value: false });
    expect(readFile(preferences)).toEqual({ drawLessInBackground: false });
    expect(await drawsLess()).toBe(false);
    applySettingsChange(preferences, null, { kind: 'draw-less-in-background', value: true });
    expect(readFile(preferences)).toEqual({});
    writeFileSync(preferences, JSON.stringify({ drawLessInBackground: 'no' }));
    expect(await drawsLess()).toBe(true);
  });

  it('sets the start scene relative to the project, and takes it out for the default', () => {
    mkdirSync(join(project, '.easel'));
    writeFileSync(projectFile(), JSON.stringify({ other: true }));
    const path = join('public', 'levels', 'A.scene.json');
    applySettingsChange(preferences, open, { kind: 'start-scene', path });
    const startScene = 'public/levels/A.scene.json';
    expect(readFile(projectFile())).toEqual({ other: true, startScene });
    applySettingsChange(preferences, open, { kind: 'start-scene', path: null });
    expect(readFile(projectFile())).toEqual({ other: true });
  });

  it('refuses a start scene that is not a scene of the project', () => {
    for (const path of ['../Other/public/A.scene.json', 'public/a.png']) {
      expect(() => applySettingsChange(preferences, open, { kind: 'start-scene', path })).toThrow(
        /not a scene of this project/,
      );
    }
    expect(() =>
      applySettingsChange(preferences, null, { kind: 'start-scene', path: 'public/A.scene.json' }),
    ).toThrow(/No project/);
  });
});

it('isSettingsChange accepts only the changes the window can make', () => {
  expect(isSettingsChange({ kind: 'code-editor', value: 'zed' })).toBe(true);
  expect(isSettingsChange({ kind: 'start-scene', path: null })).toBe(true);
  expect(isSettingsChange({ kind: 'start-scene', path: 'public/A.scene.json' })).toBe(true);
  expect(isSettingsChange({ kind: 'code-editor', value: 3 })).toBe(false);
  expect(isSettingsChange({ kind: 'look-sensitivity', value: 0.5 })).toBe(true);
  expect(isSettingsChange({ kind: 'look-sensitivity', value: '0.5' })).toBe(false);
  expect(isSettingsChange({ kind: 'look-sensitivity', value: NaN })).toBe(false);
  expect(isSettingsChange({ kind: 'draw-less-in-background', value: false })).toBe(true);
  expect(isSettingsChange({ kind: 'draw-less-in-background', value: 'no' })).toBe(false);
  expect(isSettingsChange({ kind: 'start-scene' })).toBe(false);
  expect(isSettingsChange({ kind: 'other' })).toBe(false);
  expect(isSettingsChange(null)).toBe(false);
});
