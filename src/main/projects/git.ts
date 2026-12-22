import { execFile, type ExecFileException } from 'node:child_process';

const TIMEOUT = 10 * 60_000;

/** The repositories can come from anyone, so they do not get to run or link to anything. */
const CONFIG = [
  'core.hooksPath=/dev/null',
  'core.symlinks=false',
  'protocol.ext.allow=never',
  // The files as they are in the repository, also with long paths on Windows.
  'core.autocrlf=false',
  'core.longpaths=true',
  'advice.detachedHead=false',
  'log.showSignature=false',
];

/** These would point Git at another repository, for instance when a hook started Easel. */
const REPOSITORY_VARIABLES = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR'];

/**
 * Runs the user's own Git. It uses the sign-ins it remembers, but never asks for one.
 * @param cwd A folder without files of the repository: Windows also looks for programs there.
 * @param maxBytes How much it can print before it is stopped.
 */
export function git(args: string[], cwd: string, maxBytes = 16_000_000): Promise<Buffer> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: '',
    GCM_INTERACTIVE: 'never',
    LC_ALL: 'C',
  };
  for (const name of REPOSITORY_VARIABLES) delete env[name];
  const config = CONFIG.flatMap((setting) => ['-c', setting]);
  const options = { cwd, env, timeout: TIMEOUT, maxBuffer: maxBytes, windowsHide: true };
  return new Promise((resolve, reject) => {
    execFile('git', [...config, ...args], { ...options, encoding: 'buffer' }, (error, out, err) => {
      if (error) reject(new Error(explain(error, err.toString('utf8'))));
      else resolve(out);
    });
  });
}

function explain(error: ExecFileException, output: string): string {
  if (error.code === 'ENOENT') {
    return 'Online packages need Git. Install it from https://git-scm.com and restart Easel.';
  }
  if (error.killed) return 'Git took too long. Try again.';
  if (/could not read (?:Username|Password)|Authentication failed|repo.* not found/i.test(output)) {
    return 'There is no such repository, or you have no access to it.';
  }
  if (/Could not resolve host|Failed to connect|Connection timed out/i.test(output)) {
    return 'Could not reach the repository. Check your internet connection.';
  }
  const reason = /^(?:fatal|error): (.+)$/im.exec(output)?.[1];
  return `Git could not read the repository. ${reason ?? error.message}`;
}
