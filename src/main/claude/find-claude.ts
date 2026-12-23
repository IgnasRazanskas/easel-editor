import { existsSync } from 'node:fs';
import { posix, win32 } from 'node:path';
import { findProgram } from '../code-editor';

/** How to start Claude Code. */
export interface ClaudeProgram {
  command: string;
  /** Come before all other arguments. */
  args: string[];
  /** True for a script of Windows, which only a shell can run. */
  needsShell: boolean;
}

interface Computer {
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  home: string;
}

/**
 * Finds the Claude Code that the user installed: on the PATH, or else where its installers put it.
 * An app that was not started from a terminal has a short PATH on macOS. Null if it is not there.
 */
export function findClaude({ env, platform, home }: Computer): ClaudeProgram | null {
  const isWindows = platform === 'win32';
  const paths = isWindows ? win32 : posix;
  const join = (...parts: string[]): string => paths.join(...parts);
  const folders = isWindows
    ? [
        join(home, '.local', 'bin'),
        join(env['APPDATA'] ?? join(home, 'AppData', 'Roaming'), 'npm'),
        join(home, '.claude', 'local'),
      ]
    : [
        join(home, '.local', 'bin'),
        join(home, '.claude', 'local'),
        '/opt/homebrew/bin',
        '/usr/local/bin',
        join(home, '.npm-global', 'bin'),
      ];
  const extensions = isWindows ? ['.exe', '.cmd'] : [''];
  const elsewhere = folders.flatMap((folder) =>
    extensions.map((extension) => join(folder, `claude${extension}`)),
  );
  const command =
    findProgram('claude', env, platform) ??
    elsewhere.find((file) => findProgram(file, env, platform) !== null);
  if (command === undefined) return null;
  if (!isWindows || !/\.(cmd|bat)$/i.test(command)) return { command, args: [], needsShell: false };

  // npm installs a script that starts the program. Without the shell in between it can be stopped.
  const installed = join(command, '..', 'node_modules', '@anthropic-ai', 'claude-code');
  const program = join(installed, 'bin', 'claude.exe');
  if (existsSync(program)) return { command: program, args: [], needsShell: false };
  const script = join(installed, 'cli.js');
  const node = existsSync(script) ? findProgram('node', env, platform) : null;
  if (node !== null) return { command: node, args: [script], needsShell: false };
  return { command, args: [], needsShell: true };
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
  { command }: ClaudeProgram,
  { env, platform }: Pick<Computer, 'env' | 'platform'>,
): NodeJS.ProcessEnv {
  const paths = platform === 'win32' ? win32 : posix;
  const kept = Object.entries(env).filter(([name]) => !LEFT_OUT.includes(name.toUpperCase()));
  const result = Object.fromEntries(kept);
  // Windows calls it `Path`. The programs next to it, such as Node.js, may not be on it.
  const name = Object.keys(result).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  result[name] = [result[name], paths.dirname(command)].filter(Boolean).join(paths.delimiter);
  return result;
}
