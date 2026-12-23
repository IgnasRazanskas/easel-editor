import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Worker } from 'node:worker_threads';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CodeCheckState } from '../../shared/problems';
import { CodeCheck } from './code-check';

class FakeWorker extends EventEmitter {
  postMessage = vi.fn();
  terminate = vi.fn(() => Promise.resolve(0));
}

const problem = { severity: 'error', message: 'Wrong', path: 'src/a.js', line: 1, column: 2 };

let root: string;
let workers: FakeWorker[];
let states: CodeCheckState[];
let check: CodeCheck;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-code-'));
  mkdirSync(join(root, 'src'));
  workers = [];
  states = [];
  check = new CodeCheck(
    root,
    () => {
      workers.push(new FakeWorker());
      return workers.at(-1) as unknown as Worker;
    },
    (state) => states.push(state),
  );
});

afterEach(() => {
  check.dispose();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

const checksAsked = () => workers.reduce((n, w) => n + w.postMessage.mock.calls.length, 0);

it('checks once for several requests, and again for one during a check', async () => {
  check.request();
  check.request();
  await vi.waitFor(() => expect(checksAsked()).toBe(1));
  expect(states).toEqual([{ isChecking: true, problems: [], failure: null }]);

  check.request();
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(checksAsked()).toBe(1);
  workers[0]!.emit('message', { problems: [problem], failure: null });
  expect(check.read()).toEqual({ isChecking: false, problems: [problem], failure: null });
  await vi.waitFor(() => expect(checksAsked()).toBe(2));
  expect(workers).toHaveLength(1);
});

it('checks again when a file of the project changes', async () => {
  check.request();
  await vi.waitFor(() => expect(checksAsked()).toBe(1));
  workers[0]!.emit('message', { problems: [], failure: null });
  writeFileSync(join(root, 'src', 'a.js'), 'changed');
  await vi.waitFor(() => expect(checksAsked()).toBe(2), { timeout: 5000 });
});

it('says why it could not check, and starts another worker next time', async () => {
  check.request();
  await vi.waitFor(() => expect(checksAsked()).toBe(1));
  workers[0]!.emit('error', new Error('Out of memory'));
  expect(check.read()).toEqual({ isChecking: false, problems: [], failure: 'Out of memory' });
  check.request();
  await vi.waitFor(() => expect(workers).toHaveLength(2));
});
