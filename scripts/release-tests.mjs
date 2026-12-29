/*
 * Tests a release before it is pushed: everything on this computer, and the end-to-end tests on a
 * computer with Linux and a graphics card too, which GitHub does not have.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

// Vitest finds no tests in a folder whose drive is written in lower case.
const root = join(import.meta.dirname, '..').replace(/^[a-z]:/, (drive) => drive.toUpperCase());

/** The one of Windows knows the keys of the user, unlike that of Git. */
const windowsSsh = join(process.env.SystemRoot ?? '', 'System32', 'OpenSSH', 'ssh.exe');
const SSH = process.platform === 'win32' && existsSync(windowsSsh) ? windowsSsh : 'ssh';
const SSH_OPTIONS = [
  '-o',
  'BatchMode=yes',
  '-o',
  'ConnectTimeout=10',
  '-o',
  'ServerAliveInterval=15',
];

/**
 * Runs the tests on both computers at the same time. Rejects if they fail on one.
 * @param {string | null} linux Where to log in with SSH, such as `me@laptop`, or null for only here.
 * @param {string[]} [only] Options for Playwright, to run fewer end-to-end tests.
 */
export async function runReleaseTests(linux, only = []) {
  // It is known at once if the other computer is off.
  const folder = linux && (await copyTo(linux));
  const stop = new AbortController();
  const here = testHere(only);
  // The tests there take much longer, and are of no use after a failure here.
  here.catch(() => stop.abort());
  const runs = [here, ...(folder ? [testThere(linux, folder, only, stop.signal)] : [])];
  const failed = (await Promise.allSettled(runs)).find(({ status }) => status === 'rejected');
  if (failed) throw failed.reason;
}

async function testHere(only) {
  const name = 'here';
  // The types and the style are the same on every computer, so GitHub checks those.
  await run(name, 'npm test', [], { shell: true });
  await run(name, 'npm run build', [], { shell: true });
  const cli = join(root, 'node_modules', '@playwright', 'test', 'cli.js');
  const options = ['--fully-parallel', '--workers=3', '--retries=1', '--reporter=list'];
  await run(name, process.execPath, [cli, 'test', ...options, ...only]);
}

/** Copies the last commit to a new folder on the other computer, and returns its path. */
async function copyTo(host) {
  const archive = spawn('git', ['archive', '--format=tar.gz', 'HEAD'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const command = 'd=$(mktemp -d ~/easel-release-XXXXXX) && tar -xzf - -C "$d" && echo "$d"';
  const ssh = spawn(SSH, [...SSH_OPTIONS, host, command], { stdio: ['pipe', 'pipe', 'inherit'] });
  ssh.stdin.on('error', () => undefined); // It ended early, which its code tells.
  archive.stdout.pipe(ssh.stdin);
  let output = '';
  ssh.stdout.on('data', (data) => (output += data));
  const code = await new Promise((resolve) => ssh.on('close', resolve).on('error', resolve));
  const folder = output.trim();
  // It is deleted later, so it has to be the new one.
  if (code !== 0 || !/^\/[\w./-]+\/easel-release-\w{6}$/.test(folder)) {
    throw new Error('Could not reach the computer with Linux. --skip-linux releases without it.');
  }
  return folder;
}

function testThere(host, folder, only, signal) {
  const options = ['--retries=1', '--reporter=list', ...only].map(quote).join(' ');
  const tests = [
    'npm ci --no-audit --no-fund',
    'npm run build',
    `CI=1 EASEL_E2E_GPU=1 xvfb-run --auto-servernum -- npx playwright test ${options}`,
  ].join(' && ');
  // The input stays open as long as this script runs. Without it, everything there stops too.
  const command = `
    exec 3<&0
    cd ${folder} || exit 1
    setsid bash -c ${quote(tests)} </dev/null 2>&1 & job=$!
    (cat <&3; kill -- -$job) >/dev/null 2>&1 & watch=$!
    wait $job; code=$?
    kill -- -$job $watch 2>/dev/null; sleep 1
    cd ~ && rm -rf ${folder}
    exit $code`;
  return run('linux', SSH, [...SSH_OPTIONS, host, command], { signal, stdin: 'pipe' });
}

/** Runs a program and shows what it prints, with the name of the computer before each line. */
function run(name, program, args, { signal, stdin = 'ignore', ...options } = {}) {
  const env = { ...process.env };
  delete env.CI;
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      cwd: root,
      env,
      stdio: [stdin, 'pipe', 'pipe'],
      ...options,
    });
    signal?.addEventListener('abort', () => child.stdin.end());
    for (const stream of [child.stdout, child.stderr]) {
      createInterface({ input: stream }).on('line', (line) => console.log(`[${name}] ${line}`));
    }
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`The tests failed (${name}). Nothing was released.`));
    });
  });
}

function quote(text) {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}
