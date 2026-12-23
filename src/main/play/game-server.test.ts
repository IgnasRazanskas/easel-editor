import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GameServerState } from '../../shared/game-server';
import { findProblem, GameServer } from './game-server';

let root: string;
let states: GameServerState[];
let server: GameServer;

/** Runs a script in place of Cargo, which starts another program like Cargo does. */
function serverOf(script: string): GameServer {
  writeFileSync(join(root, 'server/server.cjs'), script);
  const cargo = `require('node:child_process')
    .spawn(process.execPath, ['server.cjs'], { stdio: 'inherit' })
    .on('exit', (code) => process.exit(code ?? 1));`;
  const command = { file: process.execPath, args: ['-e', cargo] };
  return new GameServer(
    root,
    (state) => states.push(state),
    () => command,
  );
}
const isRunning = (): Promise<void> =>
  vi.waitFor(() => expect(server.read().status).toBe('running'), 10_000);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-game-server-'));
  mkdirSync(join(root, 'server/crates/easel-net'), { recursive: true });
  states = [];
});
afterEach(async () => {
  await server.stop();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

it('runs until it is stopped, with the program that Cargo started, and starts again', async () => {
  // It fails if the port is still taken by the one before.
  server = serverOf(`
    const server = require('node:net').createServer();
    server.listen(Number(process.env.PORT ?? 0), '127.0.0.1', () =>
      console.log('scenes/Main.scene.json is open on port ' + server.address().port));
  `);
  server.start();
  server.start(); // Ignored: it is starting already.
  expect(server.read().status).toBe('starting');
  await isRunning();
  const { port } = server.read();
  expect(port).toBeGreaterThan(0);
  await server.stop();
  expect(server.read()).toMatchObject({ status: 'stopped', port: null, problem: null });

  vi.stubEnv('PORT', String(port));
  server.start();
  await isRunning();
  vi.unstubAllEnvs();
  expect(server.read().port).toBe(port);
  expect(states.map(({ status }) => status).filter((s, i, all) => s !== all[i - 1])).toEqual([
    'starting',
    'running',
    'stopped',
    'starting',
    'running',
  ]);
});

it('runs anew on a restart, but only if it was started', async () => {
  server = serverOf(`
    const server = require('node:net').createServer();
    server.listen(0, '127.0.0.1', () => console.log(
      require('node:fs').readFileSync('scene.txt', 'utf8') + ' is open on port ' + server.address().port));
  `);
  writeFileSync(join(root, 'server/scene.txt'), 'first');
  await server.restart();
  expect(server.read().status).toBe('stopped');

  server.start();
  await isRunning();
  writeFileSync(join(root, 'server/scene.txt'), 'second');
  states = [];
  // As when Play is clicked twice: both wait for the one that runs in the end.
  const restarts = [server.restart(), server.restart()];
  expect(server.read()).toMatchObject({ status: 'starting', port: null, output: '' });
  await Promise.all(restarts);
  expect(server.read().status).toBe('running');
  expect(server.read().output).toContain('second');
  expect(server.read().output).not.toContain('first');
  expect(states.map(({ status }) => status)).not.toContain('stopped');
});

it('restarts one that ended by itself, and stays stopped if it is stopped meanwhile', async () => {
  server = serverOf(`process.exitCode = 1;`);
  server.start();
  await vi.waitFor(() => expect(server.read().status).toBe('stopped'), 10_000);
  writeFileSync(
    join(root, 'server/server.cjs'),
    `console.log('x is open on port 1'); setInterval(() => {}, 1000);`,
  );
  await server.restart();
  expect(server.read()).toMatchObject({ status: 'running', problem: null });

  const restart = server.restart();
  await server.stop();
  await restart;
  expect(server.read()).toMatchObject({ status: 'stopped', problem: null });
});

it('says why it ended by itself', async () => {
  server = serverOf(`
    console.error('     Running \`target/debug/game-server\`');
    console.error('Cannot listen on 0.0.0.0:7777: in use');
    process.exitCode = 1;
  `);
  server.start();
  await vi.waitFor(() => expect(server.read().status).toBe('stopped'), 10_000);
  expect(server.read().problem).toBe('Cannot listen on 0.0.0.0:7777: in use');
  expect(server.read().output).toContain('Running');
});

it('needs a server in the project, and Rust', () => {
  server = new GameServer(
    root,
    (state) => states.push(state),
    () => null,
  );
  expect(server.read().exists).toBe(true);
  expect(() => server.start()).toThrow('rustup.rs');
  rmSync(join(root, 'server'), { recursive: true });
  server.refresh();
  expect(states.map(({ exists }) => exists)).toEqual([false]);
  expect(() => server.start()).toThrow('no multiplayer server');
});

it('finds the line that matters in what Cargo printed', () => {
  const broken = `   Compiling game-server v0.1.0
warning: unused variable
error[E0425]: cannot find value \`x\` in this scope
 --> src/main.rs:12:5
error: could not compile \`game-server\``;
  expect(findProblem(broken)).toBe('error[E0425]: cannot find value `x` in this scope');
  const crashed = `     Running \`target\\debug\\game-server.exe\`
There is no server.json here.
error: process didn't exit successfully: \`target\\debug\\game-server.exe\` (exit code: 1)
`;
  expect(findProblem(crashed)).toBe('There is no server.json here.');
  expect(findProblem('error: linker `link.exe` not found')).toContain('Visual Studio Build Tools');
  expect(findProblem('')).toBe('It ended by itself.');
});
