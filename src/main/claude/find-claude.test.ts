import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { claudeEnvironment, findClaude } from './find-claude';

const { platform } = process;
const isWindows = platform === 'win32';
let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'easel-find-claude-'));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

function write(...path: string[]): string {
  const file = join(home, ...path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, '');
  return file;
}

it('finds the program on the PATH', () => {
  const command = write('tools', isWindows ? 'claude.exe' : 'claude');
  const env = { PATH: dirname(command) };
  expect(findClaude({ env, platform, home })).toEqual({ command, args: [], needsShell: false });
});

it('finds it where the installer puts it', () => {
  const command = write('.local', 'bin', isWindows ? 'claude.exe' : 'claude');
  expect(findClaude({ env: { PATH: '' }, platform, home })?.command).toBe(command);
});

it.runIf(isWindows)('starts what npm installed without its script', () => {
  const script = write('npm', 'claude.cmd');
  const env = { PATH: dirname(script), PATHEXT: '.EXE;.CMD' };
  expect(findClaude({ env, platform, home })).toEqual({
    command: script,
    args: [],
    needsShell: true,
  });
  const program = write('npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe');
  expect(findClaude({ env, platform, home })?.command).toBe(program);
});

it('uses the login of the user, not an API key', () => {
  const program = { command: join(home, 'claude'), args: [], needsShell: false };
  const env = { ANTHROPIC_API_KEY: 'key', CLAUDECODE: '1', HOME: 'me', Path: 'a' };
  expect(claudeEnvironment(program, { env, platform })).toEqual({
    HOME: 'me',
    Path: ['a', home].join(delimiter),
  });
});
