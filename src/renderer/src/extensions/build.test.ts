import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BuildStepCall } from '../../../shared/build';
import type { BuildStepsBridge } from '../../../shared/ipc';
import { PackageBuild } from './build';
import type { Added, Build, BuildStep, BuiltGame } from './editor-api';

let build: PackageBuild;
let api: Build;
let send: (call: BuildStepCall) => void;
let stop: (id: string) => void;
const answer = vi.fn<BuildStepsBridge['answer']>();
const progress = vi.fn<BuildStepsBridge['progress']>();
const write = vi.fn<BuildStepsBridge['write']>();

const call = (phase: BuildStepCall['phase']): BuildStepCall => ({
  ...{ id: phase, key: 'trees/list', phase, isOn: true, version: '1.0.0', minify: true },
  ...{ scenes: ['public/scenes/A.scene.json'], startScene: 'public/scenes/A.scene.json' },
  ...{ options: { depth: 3 }, game: 'C:\\tmp\\game', output: 'C:\\tmp\\out', system: null },
});
const add = (step: Partial<BuildStep>): Added =>
  api.addStep({ id: 'list', title: 'List', ...step });

beforeEach(() => {
  vi.resetAllMocks();
  answer.mockResolvedValue();
  write.mockRejectedValue(
    new Error("Error invoking remote method 'easel:write-build-file': Error: No space."),
  );
  build = new PackageBuild({
    onCall: (listener) => ((send = listener), () => undefined),
    onStop: (listener) => ((stop = listener), () => undefined),
    ...{ answer, progress, write },
    list: vi.fn(),
    read: () => Promise.resolve(new TextEncoder().encode('Grün')),
    copy: vi.fn(),
  });
  api = build.createBuild(
    'Trees',
    (_kind, id, cleanup) => ({ remove: cleanup(`trees/${id}`) }),
    () => undefined,
  );
});
afterEach(() => vi.useRealTimers());

it('gives a step the game and the choices, and tells how it went', async () => {
  let built: BuiltGame | null = null;
  add({
    prepare: ({ options, scenes }) => [`${String(options['depth'])}.png`, ...scenes],
    run: async (game) => {
      built = game;
      game.warn(await game.game.readText('trees.txt'));
      return 'Three oaks';
    },
  });
  send(call('prepare'));
  await vi.waitFor(() => expect(answer).toHaveBeenCalledOnce());
  const needed = ['3.png', 'scenes/A.scene.json'];
  expect(answer).toHaveBeenLastCalledWith('prepare', { needed, warnings: [], details: '' });

  send(call('run'));
  await vi.waitFor(() => expect(answer).toHaveBeenCalledTimes(2));
  const details = 'Three oaks';
  expect(answer).toHaveBeenLastCalledWith('run', { needed: [], warnings: ['Grün'], details });
  expect(built).toMatchObject({
    startScene: 'scenes/A.scene.json',
    game: { path: 'C:/tmp/game' },
    output: { path: 'C:/tmp/out' },
  });
  expect(built!.signal.aborted).toBe(true); // nothing goes on after it
});

it('asks a step what the game needs in every build, but has it prepare only if it is on', async () => {
  const prepare = vi.fn(() => 'made.png');
  add({ prepare, needs: () => Promise.resolve(['tree.png']), run: () => undefined });
  send({ ...call('prepare'), isOn: false });
  await vi.waitFor(() => expect(answer).toHaveBeenCalledOnce());
  const nothing = { warnings: [], details: '' };
  expect(answer).toHaveBeenLastCalledWith('prepare', { needed: ['tree.png'], ...nothing });
  expect(prepare).not.toHaveBeenCalled();

  send(call('prepare'));
  await vi.waitFor(() => expect(answer).toHaveBeenCalledTimes(2));
  const needed = ['made.png', 'tree.png'];
  expect(answer).toHaveBeenLastCalledWith('prepare', { needed, ...nothing });

  // Those of packages that do not have it.
  add({ prepare, run: () => undefined });
  send({ ...call('prepare'), isOn: false });
  await vi.waitFor(() => expect(answer).toHaveBeenCalledTimes(3));
  expect(answer).toHaveBeenLastCalledWith('prepare', { needed: [], ...nothing });
  expect(prepare).toHaveBeenCalledOnce();
});

it('shows only the latest of what a step does, a few times each second', () => {
  vi.useFakeTimers();
  add({
    run: (game) => {
      for (let i = 0; i <= 10; i++) game.progress(`Tree ${i}`, i / 5);
      return new Promise(() => undefined);
    },
  });
  send(call('run'));
  vi.advanceTimersByTime(1000);
  expect(progress.mock.calls).toEqual([['run', 'Tree 10', 1]]);
});

it('tells what went wrong, also when the package stops or the build is cancelled', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const failing = add({ run: (game) => game.output.write('a.txt', '') });
  send(call('run'));
  await vi.waitFor(() => expect(answer).toHaveBeenLastCalledWith('run', { error: 'No space.' }));
  failing.remove();
  send(call('run'));
  const isGone = { error: 'Its package does not run.' };
  await vi.waitFor(() => expect(answer).toHaveBeenLastCalledWith('run', isGone));

  const endless = add({ run: () => new Promise(() => undefined) });
  send(call('run'));
  endless.remove();
  const stopped = { error: 'Its package stopped.' };
  await vi.waitFor(() => expect(answer).toHaveBeenLastCalledWith('run', stopped));

  log.mockClear();
  add({
    run: ({ signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason as Error));
      }),
  });
  send(call('run'));
  stop('run');
  const cancelled = { error: 'The build was cancelled.' };
  await vi.waitFor(() => expect(answer).toHaveBeenLastCalledWith('run', cancelled));
  expect(log).not.toHaveBeenCalled(); // that is no mistake of the package
});

it('refuses steps that cannot work', () => {
  expect(() => add({})).toThrow('has no run function');
  expect(() => add({ folder: 'build/list', prepare: () => undefined })).toThrow('no run function');
  const run = (): void => undefined;
  const type = 'color' as 'string';
  expect(() => add({ run, options: [{ name: 'tint', type }] })).toThrow('options[0].type');
  expect(build.steps).toEqual([]);
});

it('takes a program for desktop apps, which has no folder of its own', () => {
  const run = vi.fn();
  const app = { program: 'server.exe', args: ['--port', '{port}'] };
  add({ app, run });
  expect(build.steps[0]).toMatchObject({ folder: null, app: { ...app, program: 'server' } });
  api.addStep({ id: 'files', title: 'Files', app: true, run });
  expect(build.steps[1]!.app).toEqual({ program: null, args: [] });
  expect(() => api.addStep({ id: 'a', title: 'A', app, folder: 'build/a', run })).toThrow('folder');
  expect(() => api.addStep({ id: 'b', title: 'B', app, prepare: run })).toThrow('no run function');
});
