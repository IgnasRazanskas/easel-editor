import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BuildOptions, BuildStepCall } from '../../shared/build';
import { BuildSteps, type WantedStep } from './build-steps';

let folder: string;
let cancel: AbortController;
let steps: BuildSteps;
let create: (...steps: WantedStep[]) => BuildSteps;
let calls: BuildStepCall[];
const stop = vi.fn();
const progress = vi.fn();
const last = (): BuildStepCall => calls.at(-1)!;
const done = { needed: [], warnings: [], details: '' };

const step = (id: string, isOn = true): WantedStep => ({
  ...{ key: `trees/${id}`, title: `Step ${id}`, packageTitle: 'Trees', isOn },
  ...{ options: { depth: 2 }, destination: null, app: null },
  folders: [join(folder, 'package'), join(folder, 'downloads')],
});

const options: BuildOptions = {
  ...{ version: '1.0.0', overwrite: false, minify: true, format: 'folder', destination: 'dist' },
  ...{ scenes: [], startScene: null, server: null, steps: [] },
};

beforeEach(() => {
  vi.resetAllMocks();
  folder = mkdtempSync(join(tmpdir(), 'easel-build-steps-'));
  for (const name of ['project', 'package', 'downloads', 'game', 'elsewhere']) {
    mkdirSync(join(folder, name));
    writeFileSync(join(folder, name, `${name}.txt`), name);
  }
  cancel = new AbortController();
  calls = [];
  const host = { send: (call: BuildStepCall) => calls.push(call), stop, progress };
  const root = join(folder, 'project');
  create = (...steps) => new BuildSteps(root, steps, options, cancel.signal, host);
  steps = create(step('list'), step('map'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

it('runs one step after the other, and keeps what they warn about', async () => {
  const prepared = steps.prepare();
  expect(last()).toMatchObject({ key: 'trees/list', phase: 'prepare', game: null, output: null });
  expect(last().system).toBeNull();
  steps.answer(last().id, { ...done, needed: ['a.png'], warnings: ['One tree is ill.'] });
  await vi.waitFor(() => expect(last().key).toBe('trees/map'));
  steps.answer(last().id, { ...done, needed: ['b.png'] });
  expect(await prepared).toEqual(['a.png', 'b.png']);

  const made = steps.run(join(folder, 'game'), join(folder, 'steps'));
  await vi.waitFor(() => expect(calls).toHaveLength(3));
  const { id } = last();
  expect(last()).toMatchObject({ phase: 'run', options: { depth: 2 } });
  steps.tell(id, 'Counting', 0.5);
  steps.tell(calls[0]!.id, 'Too late', 0.5);
  expect(progress).toHaveBeenLastCalledWith('Step list', 'Counting', 0.5);
  await steps.write(id, 'a/list.json', '[]');
  expect(await steps.list(id, 'output')).toEqual([{ path: 'a/list.json', size: 2 }]);
  expect(await steps.read(id, 'game', 'game.txt')).toHaveLength(4);
  steps.answer(id, { needed: [], warnings: ['No roots.'], details: 'Oaks' });
  await vi.waitFor(() => expect(calls).toHaveLength(4));
  await expect(steps.write(id, 'late.txt', '')).rejects.toThrow('is over');
  steps.answer(last().id, done);
  expect(await made).toMatchObject([
    { key: 'trees/list', details: 'Oaks', warnings: ['One tree is ill.', 'No roots.'] },
    { key: 'trees/map', warnings: [] },
  ]);
});

it('keeps steps in their folder, and to files of the project, the package and the build', async () => {
  void steps.run(join(folder, 'game'), join(folder, 'steps'));
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  const { id, output } = last();
  for (const path of ['../out.txt', '.', join(folder, 'project/project.txt')]) {
    await expect(steps.write(id, path, 'changed'), path).rejects.toThrow('no path in the build');
  }
  expect(readFileSync(join(folder, 'project/project.txt'), 'utf8')).toBe('project');
  await expect(steps.read(id, 'game', '../elsewhere/elsewhere.txt')).rejects.toThrow('no path');

  await steps.copy(id, 'project.txt', 'copied/project.txt');
  await steps.copy(id, join(folder, 'package'), 'copied/package');
  await steps.copy(id, join(folder, 'downloads/downloads.txt'), 'copied/downloads.txt');
  await steps.copy(id, join(folder, 'game/game.txt'), 'copied/game.txt');
  const files = (await steps.list(id, 'output')).map(({ path }) => path);
  expect(files).toEqual([
    ...['copied/downloads.txt', 'copied/game.txt'],
    ...['copied/package/package.txt', 'copied/project.txt'],
  ]);
  const outside = join(folder, 'elsewhere/elsewhere.txt');
  await expect(steps.copy(id, outside, 'a.txt')).rejects.toThrow('not in the project');
  await expect(steps.copy(id, 'gone.txt', 'a.txt')).rejects.toThrow('could not be copied');
  expect(output).toBe(join(folder, 'steps', 'trees/list'));
});

it('names the step that failed, and does not run the next one', async () => {
  const made = steps.run(join(folder, 'game'), join(folder, 'steps'));
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  steps.answer(last().id, { error: 'No trees.' });
  await expect(made).rejects.toThrow('“Step list” of Trees failed. No trees.');
  expect(calls).toHaveLength(1);
});

it('asks steps that are off only for what the game needs, and goes on without them', async () => {
  const off = { ...step('list', false), destination: 'build/list' };
  steps = create(off, step('quiet', false), step('map'));
  const prepared = steps.prepare();
  expect(last()).toMatchObject({ key: 'trees/list', phase: 'prepare', isOn: false });
  expect(progress).not.toHaveBeenCalled();
  steps.answer(last().id, { error: 'No trees.' });
  await vi.waitFor(() => expect(last().key).toBe('trees/quiet'));
  steps.answer(last().id, { ...done, needed: ['a.png'] });
  await vi.waitFor(() => expect(last()).toMatchObject({ key: 'trees/map', isOn: true }));
  steps.answer(last().id, done);
  expect(await prepared).toEqual(['a.png']);

  const made = steps.run(join(folder, 'game'), join(folder, 'steps'));
  await vi.waitFor(() => expect(last()).toMatchObject({ key: 'trees/map', phase: 'run' }));
  steps.answer(last().id, done);
  const warnings = ['The build may lack files that it needs. No trees.'];
  expect(await made).toMatchObject([
    { key: 'trees/list', destination: null, details: '', warnings },
    { key: 'trees/map', warnings: [] },
  ]);
  expect(calls).toHaveLength(4);
});

it('does not wait for a step after the build was cancelled', async () => {
  const prepared = steps.prepare();
  cancel.abort(new Error('Cancelled'));
  await expect(prepared).rejects.toThrow('Cancelled');
  expect(stop).toHaveBeenCalledWith(last().id);
  steps.answer(last().id, done);
  await expect(steps.prepare()).rejects.toThrow('Cancelled');
  expect(calls).toHaveLength(1);
});
