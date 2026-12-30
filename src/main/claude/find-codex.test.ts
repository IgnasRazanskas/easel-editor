import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { codexEnvironment, findCodex } from './find-codex';

const { platform } = process;
const isWindows = platform === 'win32';
let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'easel-find-codex-'));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

function write(...path: string[]): string {
  const file = join(home, ...path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, '');
  return file;
}

it('finds the program where the installer puts it', () => {
  const command = isWindows
    ? write('AppData/Local/Programs/OpenAI/Codex/bin/codex.exe')
    : write('.local/bin/codex');
  const program = { command, args: [], needsShell: false };
  expect(findCodex({ env: { PATH: '' }, platform, home })).toEqual(program);
});

it('uses the Codex bundled with the registered VS Code extension only as a fallback', () => {
  const computer = { env: { PATH: '' }, platform, home };
  const extensions = '.vscode/extensions';
  const folder = 'openai.chatgpt-26.1218.102019-' + platform + '-' + process.arch;
  const system = isWindows ? 'windows' : platform === 'darwin' ? 'macos' : 'linux';
  const target = system + (process.arch === 'arm64' ? '-aarch64' : '-x86_64');
  const file = isWindows ? 'codex.exe' : 'codex';
  const command = write(extensions, folder, 'bin', target, file);
  const index = write(extensions, 'extensions.json');
  const identifier = { id: 'openai.chatgpt' };
  const register = (relativeLocation: string): void =>
    writeFileSync(index, JSON.stringify([{ identifier, relativeLocation }]));

  // Leftovers from an update, or an index being rewritten, do not count.
  expect(findCodex(computer)).toBeNull();
  register('openai.chatgpt-0.1.0');
  expect(findCodex(computer)).toBeNull();
  register('openai.chatgpt-0.1.0/../' + folder);
  expect(findCodex(computer)).toBeNull();
  register(folder);
  expect(findCodex(computer)).toEqual({ command, args: [], needsShell: false });

  const standalone = write('.local/bin', file);
  expect(findCodex(computer)?.command).toBe(standalone);
});

it.runIf(isWindows)('starts what npm installed with Node.js, without its script', () => {
  const script = write('npm', 'codex.cmd');
  const node = write('node', 'node.exe');
  const env = { PATH: [dirname(script), dirname(node)].join(delimiter), PATHEXT: '.EXE;.CMD' };
  expect(findCodex({ env, platform, home })?.needsShell).toBe(true);
  const start = write('npm/node_modules/@openai/codex/bin/codex.js');
  const program = { command: node, args: [start], needsShell: false };
  expect(findCodex({ env, platform, home })).toEqual(program);
});

it('uses the login of the user, and reaches Easel past a proxy', () => {
  const program = { command: join(home, 'codex'), args: [], needsShell: false };
  const env = { OPENAI_API_KEY: 'key', CODEX_API_KEY: 'key', CODEX_HOME: 'me', PATH: 'a' };
  const expected = { CODEX_HOME: 'me', PATH: ['a', home].join(delimiter) };
  expect(codexEnvironment(program, { env, platform })).toEqual(expected);
  const proxy = { HTTPS_PROXY: 'http://proxy', NO_PROXY: 'intranet' };
  expect(codexEnvironment(program, { env: { ...env, ...proxy }, platform })).toEqual({
    ...expected,
    HTTPS_PROXY: 'http://proxy',
    NO_PROXY: 'intranet,127.0.0.1',
  });
});
