import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProgramCommand, ProgramUpdate } from '../../shared/programs';
import { PackagePrograms } from './package-programs';

let root: string;
let updates: ProgramUpdate[];
let programs: PackagePrograms;

/** A script of the project, run with the Node of the tests. */
const node = (script: string, changes: Partial<ProgramCommand> = {}): ProgramCommand => {
  writeFileSync(join(root, 'tool.cjs'), script);
  const args = [join(root, 'tool.cjs')];
  return { command: process.execPath, args, folder: '', env: {}, input: null, ...changes };
};
const textOf = (key: string, isError = false): string =>
  (programs.read(key)?.output ?? [])
    .filter((piece) => piece.isError === isError)
    .map(({ text }) => text)
    .join('');
const hasEnded = (key: string): Promise<void> =>
  vi.waitFor(() => expect(programs.read(key)?.end).toBeTruthy(), 10_000);
const isRunning = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel programs & 100% '));
  updates = [];
  programs = new PackagePrograms(root, (update) => updates.push(update));
});
afterEach(async () => {
  await programs.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

it('runs a program with what it was given, and tells what it printed', async () => {
  mkdirSync(join(root, 'art'));
  const script = `
    const { SIZE } = process.env;
    console.log(process.cwd().split(/[\\\\/]/).pop(), SIZE, ...process.argv.slice(2));
    console.error('Smaller than usual');
    process.stdin.on('data', (text) => console.log('got ' + text));
    process.stdin.on('end', () => process.exit(3));`;
  const command = node(script, { folder: 'art', env: { SIZE: '64' }, input: 'a tree' });
  const args = ['--name', 'big "tree" & %PATH%'];
  programs.start('trees/bake', { ...command, args: [...command.args, ...args] });
  await hasEnded('trees/bake');
  expect(textOf('trees/bake')).toBe('art 64 --name big "tree" & %PATH%\ngot a tree\n');
  expect(textOf('trees/bake', true)).toBe('Smaller than usual\n');
  const { end, count } = programs.read('trees/bake')!;
  expect(end).toEqual({ code: 3, problem: 'It ended with the code 3.' });
  // The window got each piece once.
  expect(updates.at(-1)).toMatchObject({ key: 'trees/bake', count, end });
  expect(updates.flatMap(({ output }) => output)).toHaveLength(count);
});

it('ends a program with everything that it started', async () => {
  const child = `setInterval(() => {}, 1000); console.log('child ' + process.pid);`;
  programs.start(
    'trees/watch',
    node(`require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}],
      { stdio: 'inherit' });`),
  );
  await vi.waitFor(() => expect(textOf('trees/watch')).toContain('child'), 10_000);
  const pid = Number(/child (\d+)/.exec(textOf('trees/watch'))![1]);
  expect(isRunning(pid)).toBe(true);
  expect(() => programs.start('trees/watch', node(''))).toThrow('"watch" runs already');

  await programs.stop('trees/watch');
  expect(programs.read('trees/watch')!.end).toEqual({ code: null, problem: null });
  await vi.waitFor(() => expect(isRunning(pid)).toBe(false), 5000);
  programs.start('trees/watch', node(`console.log('again')`));
  await hasEnded('trees/watch');
  expect(textOf('trees/watch')).toBe('again\n');
});

it('ends those of a package that is gone, and all with the project', async () => {
  const forever = `setInterval(() => {}, 1000); console.log(process.pid);`;
  for (const key of ['trees/a', 'trees/:1', 'maps/a']) programs.start(key, node(forever));
  const pids = await vi.waitFor(() => {
    const found = ['trees/a', 'trees/:1', 'maps/a'].map((key) => Number(textOf(key)));
    expect(found.every(Boolean)).toBe(true);
    return found;
  }, 10_000);
  await programs.drop((key) => key.startsWith('trees/'));
  expect(pids.map(isRunning)).toEqual([false, false, true]);
  expect(programs.read('trees/a')).toBeNull();
  await programs.close();
  expect(isRunning(pids[2]!)).toBe(false);
  expect(() => programs.start('maps/a', node(''))).toThrow('The project is closed.');
});

it('keeps the end of a long output, and forgets one that only somebody waited for', async () => {
  const script = `for (let i = 0; i < 3000; i++) console.log(String(i).padStart(29, '.'));`;
  programs.start('trees/long', node(script));
  await hasEnded('trees/long');
  expect(textOf('trees/long')).toHaveLength(50_000);
  expect(textOf('trees/long')).toMatch(/2999\n$/);
  programs.start('trees/:1', node(script));
  await vi.waitFor(
    () => expect(updates.at(-1)).toMatchObject({ key: 'trees/:1', end: {} }),
    10_000,
  );
  expect(updates.at(-1)!.end).toEqual({ code: 0, problem: null });
  expect(programs.read('trees/:1')).toBeNull();
});

it('says what is missing', () => {
  const nothing = node('');
  expect(programs.find('no-such-program')).toBeNull();
  expect(programs.find('tool.cjs')).toBeNull(); // not on the PATH
  expect(programs.find('./tool.cjs')).toBe(join(root, 'tool.cjs'));
  expect(() => programs.start('trees/a', { ...nothing, command: 'no-such-program' })).toThrow(
    'There is no program no-such-program on this computer.',
  );
  expect(() => programs.start('trees/a', { ...nothing, folder: 'gone' })).toThrow('no folder');
});

it.runIf(process.platform === 'win32')(
  'runs scripts of Windows, but not with any text',
  async () => {
    writeFileSync(join(root, 'hello.cmd'), '@echo Hello %*\r\n');
    const hello = (...args: string[]): ProgramCommand => ({
      ...node(''),
      command: './hello.cmd',
      args,
    });
    programs.start('trees/hello', hello('a & b'));
    await hasEnded('trees/hello');
    expect(textOf('trees/hello')).toBe('Hello "a & b"\r\n');
    expect(() => programs.start('trees/hello', hello('%PATH%'))).toThrow(
      'is a script, which cannot',
    );
  },
);
