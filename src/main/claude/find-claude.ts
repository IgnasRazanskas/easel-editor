import { existsSync } from 'node:fs';
import { posix, win32 } from 'node:path';
import { findProgram } from '../code-editor';

/** How to start Claude Code, or the program of another AI. */
export interface AgentProgram {
  command: string;
  /** Come before all other arguments. */
  args: string[];
  /** True for a script of Windows, which only a shell can run. */
  needsShell: boolean;
}

export interface Computer {
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  home: string;
}

/** What is known about how a program is installed. */
interface Installation {
  /** What it is called in a terminal. */
  name: string;
  /** Where its installers put it, apart from npm and Homebrew. */
  folders: readonly string[];
  /** The npm package, with the files in it that start the program: itself, or a script for Node.js. */
  npm: { name: string; program?: string; script: string };
}

/**
 * Finds a program that the user installed: on the PATH, or else where its installers put it. An
 * app that was not started from a terminal has a short PATH on macOS. Null if it is not there.
 */
export function findInstalled(
  { name, folders, npm }: Installation,
  { env, platform, home }: Computer,
): AgentProgram | null {
  const isWindows = platform === 'win32';
  const paths = isWindows ? win32 : posix;
  const join = (...parts: string[]): string => paths.join(...parts);
  const others = isWindows
    ? [join(env['APPDATA'] ?? join(home, 'AppData', 'Roaming'), 'npm')]
    : ['/opt/homebrew/bin', '/usr/local/bin', join(home, '.npm-global', 'bin')];
  const extensions = isWindows ? ['.exe', '.cmd'] : [''];
  const elsewhere = [...folders, ...others].flatMap((folder) =>
    extensions.map((extension) => join(folder, `${name}${extension}`)),
  );
  const command =
    findProgram(name, env, platform) ??
    elsewhere.find((file) => findProgram(file, env, platform) !== null);
  if (command === undefined) return null;
  if (!isWindows || !/\.(cmd|bat)$/i.test(command)) return { command, args: [], needsShell: false };

  // npm installs a script that starts the program. Without the shell in between it can be stopped.
  const installed = join(command, '..', 'node_modules', ...npm.name.split('/'));
  const program = npm.program === undefined ? null : join(installed, npm.program);
  if (program !== null && existsSync(program)) {
    return { command: program, args: [], needsShell: false };
  }
  const script = join(installed, npm.script);
  const node = existsSync(script) ? findProgram('node', env, platform) : null;
  if (node !== null) return { command: node, args: [script], needsShell: false };
  return { command, args: [], needsShell: true };
}

/** Finds the Claude Code that the user installed. Null if it is not there. */
export function findClaude(computer: Computer): AgentProgram | null {
  const { platform, home } = computer;
  const paths = platform === 'win32' ? win32 : posix;
  return findInstalled(
    {
      name: 'claude',
      folders: [paths.join(home, '.local', 'bin'), paths.join(home, '.claude', 'local')],
      npm: { name: '@anthropic-ai/claude-code', program: 'bin/claude.exe', script: 'cli.js' },
    },
    computer,
  );
}

/** Would use an API key, make the program think it runs inside of another one, or change a build. */
const LEFT_OUT = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDECODE',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_SESSION_ID',
  'NODE_ENV',
];

/**
 * What the program gets of the environment of Easel. Keys of the API are left out, so that it uses
 * the login, and with it the plan, of the user.
 */
export function claudeEnvironment(
  program: AgentProgram,
  computer: Pick<Computer, 'env' | 'platform'>,
): NodeJS.ProcessEnv {
  return environmentWithout(LEFT_OUT, program, computer);
}

/** @param leftOut Names in capitals. */
export function environmentWithout(
  leftOut: readonly string[],
  { command }: AgentProgram,
  { env, platform }: Pick<Computer, 'env' | 'platform'>,
): NodeJS.ProcessEnv {
  const paths = platform === 'win32' ? win32 : posix;
  const kept = Object.entries(env).filter(([name]) => !leftOut.includes(name.toUpperCase()));
  const result = Object.fromEntries(kept);
  // Windows calls it `Path`. The programs next to it, such as Node.js, may not be on it.
  const name = Object.keys(result).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  result[name] = [result[name], paths.dirname(command)].filter(Boolean).join(paths.delimiter);
  return result;
}
