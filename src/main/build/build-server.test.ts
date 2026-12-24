import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildServer, type ServerBuild, type Tools } from './build-server';

let root: string;
const onSystem = vi.fn();

beforeEach(() => {
  onSystem.mockClear();
  root = mkdtempSync(join(tmpdir(), 'easel-build-server-'));
  mkdirSync(join(root, 'server/crates/easel-net'), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const tools = (platform: NodeJS.Platform = 'win32'): Tools => ({
  cargo: { file: process.execPath, args: ['cargo.cjs'] },
  rustup: null,
  platform,
});
/** Runs a script in place of Cargo. */
function build(
  script: string,
  signal = new AbortController().signal,
  platform?: NodeJS.Platform,
  minify = true,
): Promise<ServerBuild> {
  writeFileSync(join(root, 'server/cargo.cjs'), script);
  return buildServer(root, signal, minify, onSystem, () => tools(platform));
}
const artifact = (kind: string, executable: string | null): string =>
  JSON.stringify({ reason: 'compiler-artifact', target: { kind: [kind] }, executable });
const print = (lines: string[]): string => `console.log(${JSON.stringify(lines.join('\n'))});`;
const fail = (errors: string): string =>
  `console.error(${JSON.stringify(errors)}); process.exitCode = 101;`;
/** A Cargo that makes `.exe` programs unless it builds for another system. */
const compiler = `const triple = process.argv[process.argv.indexOf('--target') + 1];
const other = process.argv.includes('--target');
const executable = other ? '/out/' + triple + '/game-server' : '/out/game-server.exe';
console.log(JSON.stringify({ reason: 'compiler-artifact', target: { kind: ['bin'] }, executable }));`;

it('makes a program for Windows and one for Linux', async () => {
  expect(await build(compiler)).toEqual({
    programs: [
      { path: '/out/game-server.exe', name: 'game-server.exe' },
      { path: '/out/x86_64-unknown-linux-musl/game-server', name: 'game-server' },
    ],
    systems: ['Windows', 'Linux'],
    missing: [],
  });
  expect(onSystem.mock.calls).toEqual([['Windows'], ['Linux']]);
});

it('makes small programs only if asked to', async () => {
  const script = `const name = '/out/lto-' + process.env.CARGO_PROFILE_RELEASE_LTO;
console.log(JSON.stringify({ reason: 'compiler-artifact', target: { kind: ['bin'] }, executable: name }));`;
  expect((await build(script)).programs[0]!.name).toBe('lto-fat');
  const readable = await build(script, undefined, undefined, false);
  expect(readable.programs[0]!.name).toBe('lto-undefined');
});

it('puts the C library into the program for Windows', async () => {
  const script = `const flags = process.env.CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS ?? '';
const name = '/out/static-' + flags.includes('+crt-static');
console.log(JSON.stringify({ reason: 'compiler-artifact', target: { kind: ['bin'] }, executable: name }));`;
  expect((await build(script)).programs[0]!.name).toBe('static-true');
});

it('keeps those of macOS and Linux apart', async () => {
  const { programs } = await build(compiler, undefined, 'darwin');
  expect(programs.map(({ name }) => name)).toEqual([
    'game-server.exe-macos',
    'game-server',
    'game-server',
  ]);
});

it('goes on without the other system, and says what it needs', async () => {
  const script = `if (process.argv.includes('--target')) {
  ${fail('error[E0463]: ...\nnote: the target may not be installed')}
} else { ${print([artifact('bin', '/out/game-server.exe')])} }`;
  const result = await build(script);
  expect(result.systems).toEqual(['Windows']);
  expect(result.missing).toEqual([
    'No server program for Linux. Install what Rust needs for it with: ' +
      'rustup target add x86_64-unknown-linux-musl',
  ]);
});

it('finds the program that Cargo made', async () => {
  const lines = [
    'not a message',
    artifact('lib', null),
    artifact('bin', '/out/tool'),
    artifact('bin', '/out/game-server.exe'),
    artifact('example', '/out/example'),
    JSON.stringify({ reason: 'build-finished', success: true }),
  ];
  expect((await build(print(lines))).programs[0]!.path).toBe('/out/game-server.exe');
  // One that the project gave another name.
  const renamed = await build(print([artifact('bin', '/out/arena')]));
  expect(renamed.programs[0]!.name).toBe('arena');
  await expect(build(print([artifact('lib', null)]))).rejects.toThrow('no program');
});

it('says what is wrong in the code, and where', async () => {
  const errors = 'error[E0425]: cannot find value `x`\n  --> src/main.rs:12:5\nerror: could not';
  await expect(build(fail(errors))).rejects.toThrow(
    'The server could not be built. error[E0425]: cannot find value `x`\n--> src/main.rs:12:5',
  );
});

it('needs a server in the project, and Rust', async () => {
  const { signal } = new AbortController();
  const none = (): Tools => ({ ...tools(), cargo: null });
  await expect(buildServer(root, signal, true, onSystem, none)).rejects.toThrow('rustup.rs');
  rmSync(join(root, 'server'), { recursive: true });
  await expect(buildServer(root, signal, true)).rejects.toThrow('no multiplayer server');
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
