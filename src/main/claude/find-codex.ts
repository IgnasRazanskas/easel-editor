import { posix, win32 } from 'node:path';
import { environmentWithout, findInstalled, type AgentProgram, type Computer } from './find-claude';

/** Finds Codex, the program for ChatGPT, if the user installed it. Null if it is not there. */
export function findCodex(computer: Computer): AgentProgram | null {
  const { env, platform, home } = computer;
  const isWindows = platform === 'win32';
  const paths = isWindows ? win32 : posix;
  const local = env['LOCALAPPDATA'] ?? paths.join(home, 'AppData', 'Local');
  const installer = isWindows ? [paths.join(local, 'Programs', 'OpenAI', 'Codex', 'bin')] : [];
  return findInstalled(
    {
      name: 'codex',
      folders: [...installer, paths.join(home, '.local', 'bin')],
      npm: { name: '@openai/codex', script: 'bin/codex.js' },
    },
    computer,
  );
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
