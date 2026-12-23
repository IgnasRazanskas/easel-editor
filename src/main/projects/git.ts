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

/** Git ended with an error. */
export class GitError extends Error {
  override name = 'GitError';
  /** What Git ended with, or null if it did not run to its end. */
  readonly code: number | null;
  readonly isMissing: boolean;
  readonly isTooSlow: boolean;
  /** True if it printed more than it was allowed to. */
  readonly isTooLarge: boolean;

  constructor(
    { code, killed, message }: ExecFileException,
    /** All that Git and the hooks of the repository wrote. */
    readonly output: string,
  ) {
    super(message);
    this.code = typeof code === 'number' ? code : null;
    this.isMissing = code === 'ENOENT';
    this.isTooLarge = code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
    this.isTooSlow = killed === true && !this.isTooLarge;
  }

  /** What Git says went wrong, if it says so in a way of its own. */
  get reason(): string | undefined {
    return /^(?:fatal|error): (.+)$/im.exec(this.output)?.[1];
  }
}

export interface GitOptions {
  /** A folder without files of the repository: Windows also looks for programs there. */
  cwd: string;
  /** Settings for this command only, as `name=value`. */
  config: readonly string[];
  /** How much it can print before it is stopped. */
  maxBytes?: number;
  /** What it reads. */
  input?: string;
}

/**
 * Runs the user's own Git. It uses the sign-ins it remembers, but never asks for one. Rejects with
 * a {@link GitError}.
 */
export function runGit(args: readonly string[], options: GitOptions): Promise<Buffer> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: '',
    GCM_INTERACTIVE: 'never',
    LC_ALL: 'C',
  };
  for (const name of REPOSITORY_VARIABLES) delete env[name];
  const { cwd, config, maxBytes = 16_000_000, input } = options;
  const all = [...config.flatMap((setting) => ['-c', setting]), ...args];
  const settings = { cwd, env, timeout: TIMEOUT, maxBuffer: maxBytes, windowsHide: true };
  return new Promise((resolve, reject) => {
    const child = execFile('git', all, { ...settings, encoding: 'buffer' }, (error, out, err) => {
      if (error) reject(new GitError(error, `${err.toString('utf8')}\n${out.toString('utf8')}`));
      else resolve(out);
    });
    // It can end before it has read everything, which it then says itself.
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(input);
  });
}

/** Runs Git for the repository of a package, see {@link GitOptions}. */
export async function git(args: string[], cwd: string, maxBytes?: number): Promise<Buffer> {
  try {
    return await runGit(args, { cwd, config: CONFIG, ...(maxBytes ? { maxBytes } : {}) });
  } catch (error) {
    throw new Error(explain(error as GitError), { cause: error });
  }
}

function explain(error: GitError): string {
  const { output } = error;
  if (error.isMissing) {
    return 'Online packages need Git. Install it from https://git-scm.com and restart Easel.';
  }
  if (error.isTooSlow) return 'Git took too long. Try again.';
  if (/could not read (?:Username|Password)|Authentication failed|repo.* not found/i.test(output)) {
    return 'There is no such repository, or you have no access to it.';
  }
  if (/Could not resolve host|Failed to connect|Connection timed out/i.test(output)) {
    return 'Could not reach the repository. Check your internet connection.';
  }
  return `Git could not read the repository. ${error.reason ?? error.message}`;
}
