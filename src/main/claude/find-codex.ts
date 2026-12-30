import { readFileSync } from 'node:fs';
import { posix, win32 } from 'node:path';
import { asRecord } from '../../shared/records';
import { findProgram } from '../code-editor';
import { environmentWithout, findInstalled, type AgentProgram, type Computer } from './find-claude';

/** Finds Codex, the program for ChatGPT, if the user installed it. Null if it is not there. */
export function findCodex(computer: Computer): AgentProgram | null {
  const { env, platform, home } = computer;
  const isWindows = platform === 'win32';
  const paths = isWindows ? win32 : posix;
  const local = env['LOCALAPPDATA'] ?? paths.join(home, 'AppData', 'Local');
  const installer = isWindows ? [paths.join(local, 'Programs', 'OpenAI', 'Codex', 'bin')] : [];
  const installed = findInstalled(
    {
      name: 'codex',
      folders: [...installer, paths.join(home, '.local', 'bin')],
      npm: { name: '@openai/codex', script: 'bin/codex.js' },
    },
    computer,
  );
  return installed ?? fromVSCode(computer);
}

/** VS Code can leave old versions on disk after an update. Use only the one it has registered. */
function fromVSCode({ home, platform, env }: Computer): AgentProgram | null {
  const system = platform === 'win32' ? 'windows' : platform === 'darwin' ? 'macos' : platform;
  const arch = process.arch === 'arm64' ? 'aarch64' : process.arch === 'x64' ? 'x86_64' : null;
  if (!arch) return null;
  const paths = platform === 'win32' ? win32 : posix;
  const extensions = paths.join(home, '.vscode', 'extensions');
  let entries: unknown;
  try {
    entries = JSON.parse(readFileSync(paths.join(extensions, 'extensions.json'), 'utf8'));
  } catch {
    return null;
  }
  if (!Array.isArray(entries)) return null;
  for (const entry of entries) {
    const { identifier, relativeLocation } = asRecord(entry);
    if (asRecord(identifier).id !== 'openai.chatgpt') continue;
    if (
      typeof relativeLocation !== 'string' ||
      !/^openai\.chatgpt-\d[\w.-]*$/.test(relativeLocation)
    ) {
      continue;
    }
    const bin = paths.join(extensions, relativeLocation, 'bin', `${system}-${arch}`);
    const file = paths.join(bin, platform === 'win32' ? 'codex.exe' : 'codex');
    const command = findProgram(file, env, platform);
    if (command) return { command, args: [], needsShell: false };
  }
  return null;
}

/** Would use an API key, make the program think it runs inside of another one, or change a build. */
const LEFT_OUT = [
  'OPENAI_API_KEY',
  'CODEX_API_KEY',
  'CODEX_INTERNAL_ORIGINATOR_OVERRIDE',
  'CODEX_SANDBOX',
  'CODEX_SANDBOX_NETWORK_DISABLED',
  'CODEX_THREAD_ID',
  'NODE_ENV',
];
/** Where the tools of Easel are, which no proxy can reach. */
const LOCAL = '127.0.0.1';

/**
 * What the program gets of the environment of Easel. Keys of the API are left out, so that it uses
 * the login, and with it the plan, of the user.
 */
export function codexEnvironment(
  program: AgentProgram,
  computer: Pick<Computer, 'env' | 'platform'>,
): NodeJS.ProcessEnv {
  const result = environmentWithout(LEFT_OUT, program, computer);
  const hasProxy = Object.keys(result).some((name) => /^(https?|all)_proxy$/i.test(name));
  if (!hasProxy) return result;
  const name = Object.keys(result).find((key) => key.toUpperCase() === 'NO_PROXY') ?? 'NO_PROXY';
  return { ...result, [name]: [result[name], LOCAL].filter(Boolean).join(',') };
}
