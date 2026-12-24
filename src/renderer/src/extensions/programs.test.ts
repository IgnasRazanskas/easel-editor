import { beforeEach, expect, it, vi } from 'vitest';
import type { ProgramsBridge } from '../../../shared/ipc';
import type { ProgramState, ProgramUpdate } from '../../../shared/programs';
import type { Programs } from './editor-api';
import { PackageScope } from './package-scope';
import { createPrograms, ProgramUpdates } from './programs';

const report = vi.fn();
let tell: (update: ProgramUpdate) => void;
let known: ProgramState | null;
let scope: PackageScope;
let programs: Programs;
const bridge = {
  find: vi.fn(() => Promise.resolve('C:/tools/bake.exe')),
  start: vi.fn<ProgramsBridge['start']>(() => Promise.resolve()),
  read: vi.fn(() => Promise.resolve(known)),
  write: vi.fn(() => Promise.resolve()),
  stop: vi.fn(() => Promise.resolve()),
  onUpdate: (listener: typeof tell) => {
    tell = listener;
    return () => undefined;
  },
};
const print = (key: string, count: number, text: string, isError = false): void =>
  tell({ key, output: [{ text, isError }], count, end: null });

beforeEach(() => {
  vi.clearAllMocks();
  known = null;
  scope = new PackageScope('trees', report);
  programs = createPrograms('trees', scope, new ProgramUpdates(bridge), () => undefined);
});

it('runs a program to its end, and gives what it printed', async () => {
  const onOutput = vi.fn();
  const running = programs.run({ command: 'bake', args: ['--size', '64'], onOutput });
  const [name, id, command] = bridge.start.mock.lastCall!;
  expect(name).toBe('trees');
  expect(command).toEqual({
    ...{ command: 'bake', args: ['--size', '64'], folder: '', env: {}, input: '' },
  });
  const key = `trees/${id}`;
  print(key, 1, 'one\n');
  print(key, 2, 'careful\n', true);
  tell({
    key,
    output: [{ text: 'two\n', isError: false }],
    count: 3,
    end: { code: 2, problem: 'It ended with the code 2.' },
  });
  expect(await running).toEqual({
    exitCode: 2,
    problem: 'It ended with the code 2.',
    output: 'one\ntwo\n',
    errors: 'careful\n',
  });
  expect(onOutput.mock.calls).toEqual([
    ['one\n', false],
    ['careful\n', true],
    ['two\n', false],
  ]);
  scope.stop();
  expect(bridge.stop).not.toHaveBeenCalled(); // it is over
});

it('stops a run when it is cancelled, or when the package stops', async () => {
  const cancel = new AbortController();
  const running = programs.run({ command: 'bake', signal: cancel.signal });
  const id = bridge.start.mock.lastCall![1];
  await Promise.resolve();
  await Promise.resolve();
  cancel.abort(new Error('Not now'));
  await vi.waitFor(() => expect(bridge.stop).toHaveBeenCalledWith('trees', id));
  tell({ key: `trees/${id}`, output: [], count: 0, end: { code: null, problem: null } });
  await expect(running).rejects.toThrow('Not now');

  void programs.run({ command: 'bake' });
  scope.stop();
  expect(bridge.stop).toHaveBeenLastCalledWith('trees', bridge.start.mock.lastCall![1]);
});

it('starts a program that others find again, with what it printed before', async () => {
  const first = await programs.start({ id: 'watch', command: 'bake' });
  print('trees/watch', 1, 'ready\n');
  expect(first.output).toEqual([{ text: 'ready\n', isError: false }]);
  expect(first.isRunning).toBe(true);
  scope.stop();

  // Such as after the window was loaded again.
  scope = new PackageScope('trees', report);
  programs = createPrograms('trees', scope, new ProgramUpdates(bridge), () => undefined);
  expect(await programs.get('other')).toBeNull();
  known = { output: [{ text: 'ready\nbaked\n', isError: false }], count: 2, end: null };
  const looking = programs.get('watch');
  print('trees/watch', 2, 'baked\n'); // the answer has this already
  print('trees/watch', 3, 'again\n');
  const second = (await looking)!;
  expect(second.output).toEqual([{ text: 'ready\nbaked\nagain\n', isError: false }]);

  const ended = vi.fn(() => {
    throw new Error('No tree');
  });
  second.onEnd(ended);
  tell({ key: 'trees/watch', output: [], count: 3, end: { code: null, problem: null } });
  expect(second).toMatchObject({ isRunning: false, exitCode: null, problem: null });
  expect(ended).toHaveBeenCalledOnce();
  expect(report).toHaveBeenCalledWith(new Error('No tree'));
  // The one that is started next is not this one.
  print('trees/watch', 1, 'new\n');
  expect(second.output).toHaveLength(1);
});

it('gives errors as the main process has them', async () => {
  const message =
    "Error invoking remote method 'easel:start-program': Error: There is no program x";
  bridge.start.mockRejectedValue(new Error(message));
  await expect(programs.run({ command: 'x' })).rejects.toThrow(/^There is no program x$/);
  await expect(programs.start({ id: 'x', command: 'x' })).rejects.toThrow(
    /^There is no program x$/,
  );
  await expect(programs.start({ id: 'a b', command: 'x' })).rejects.toThrow('is no id');
});
