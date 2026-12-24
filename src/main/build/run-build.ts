import { utilityProcess, type UtilityProcess } from 'electron';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BuildResult } from '../../shared/build';
import type { BuildHost, BuildJob } from './build-game';
import type { BuildAnswer, BuildMessage } from './build-worker';
import workerPath from './build-worker?modulePath';

/**
 * Builds a game in a process of its own. Vite takes the mode from `NODE_ENV`, which Play sets to
 * `development` in this one, and the config of a project is code that can do anything.
 * @param signal Stops the build, unless it is replacing the last one already.
 * @param host Does what the process cannot do itself.
 */
export async function runBuild(
  job: Omit<BuildJob, 'temporary'>,
  signal: AbortSignal,
  host: BuildHost,
): Promise<BuildResult> {
  signal.throwIfAborted();
  // Not in the process, which can be stopped at any time and leaves its files then.
  const temporary = await mkdtemp(join(tmpdir(), 'easel-build-'));
  const child = utilityProcess.fork(workerPath, [], {
    cwd: job.root,
    env: { ...process.env, NODE_ENV: 'production' },
    serviceName: 'Easel Build',
  });
  const ended = new Promise((resolve) => child.once('exit', resolve));
  try {
    return await talkTo(child, { ...job, temporary }, signal, host);
  } finally {
    child.kill();
    await ended;
    await rm(temporary, { recursive: true, force: true, maxRetries: 5 }).catch(console.error);
  }
}

function talkTo(
  child: UtilityProcess,
  job: BuildJob,
  signal: AbortSignal,
  host: BuildHost,
): Promise<BuildResult> {
  return new Promise((resolve, reject) => {
    const stop = (): void => reject(signal.reason as Error);
    signal.addEventListener('abort', stop);
    const answer = (message: BuildAnswer): void => child.postMessage(message);
    child.once('spawn', () => child.postMessage(job));
    child.on('message', (message: BuildMessage) => {
      switch (message.kind) {
        case 'progress':
          return host.progress(message.title);
        case 'steps':
          host
            .runSteps(message.game, message.output)
            .then((made) => answer({ kind: 'steps', made }), reject);
          return;
        case 'place':
          host.beforePlacing().then(() => {
            signal.removeEventListener('abort', stop);
            answer({ kind: 'place' });
          }, reject);
          return;
        case 'result':
          return resolve(message.result);
        case 'error':
          return reject(new Error(message.error));
      }
    });
    child.once('exit', (code) => {
      signal.removeEventListener('abort', stop);
      reject(new Error(`The build stopped unexpectedly, with code ${code}.`));
    });
  });
}
