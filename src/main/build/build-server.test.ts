import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildServer } from './build-server';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-build-server-'));
  mkdirSync(join(root, 'server/crates/easel-net'), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

/** Runs a script in place of Cargo. */
function build(script: string, signal = new AbortController().signal): Promise<string> {
  writeFileSync(join(root, 'server/cargo.cjs'), script);
  return buildServer(root, signal, () => ({ file: process.execPath, args: ['cargo.cjs'] }));
}
const artifact = (kind: string, executable: string | null): string =>
  JSON.stringify({ reason: 'compiler-artifact', target: { kind: [kind] }, executable });
const print = (lines: string[]): string => `console.log(${JSON.stringify(lines.join('\n'))});`;

it('finds the program that Cargo made', async () => {
  const lines = [
    'not a message',
    artifact('lib', null),
    artifact('bin', '/out/tool'),
    artifact('bin', '/out/game-server.exe'),
    artifact('example', '/out/example'),
    JSON.stringify({ reason: 'build-finished', success: true }),
  ];
  expect(await build(print(lines))).toBe('/out/game-server.exe');
  // One that the project gave another name.
  expect(await build(print([artifact('bin', '/out/arena')]))).toBe('/out/arena');
  await expect(build(print([artifact('lib', null)]))).rejects.toThrow('no program');
});

it('says what is wrong in the code, and where', async () => {
  const errors = 'error[E0425]: cannot find value `x`\n  --> src/main.rs:12:5\nerror: could not';
  const failing = `console.error(${JSON.stringify(errors)}); process.exitCode = 101;`;
  await expect(build(failing)).rejects.toThrow(
    'The server could not be built. error[E0425]: cannot find value `x`\n--> src/main.rs:12:5',
  );
});

it('needs a server in the project, and Rust', async () => {
  const { signal } = new AbortController();
  await expect(buildServer(root, signal, () => null)).rejects.toThrow('rustup.rs');
  rmSync(join(root, 'server'), { recursive: true });
  await expect(buildServer(root, signal)).rejects.toThrow('no multiplayer server');
});

it('can be stopped', async () => {
  const stopping = new AbortController();
  const building = build(
    `require('node:fs').writeFileSync('started', ''); setInterval(() => {}, 1000);`,
    stopping.signal,
  );
  const stopped = expect(building).rejects.toThrow();
  await vi.waitFor(() => expect(existsSync(join(root, 'server/started'))).toBe(true), 10_000);
  stopping.abort();
  await stopped;
});
