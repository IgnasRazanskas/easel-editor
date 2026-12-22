import { utilityProcess } from 'electron';
import type { BuildResult } from '../../shared/build';
import type { BuildJob } from './build-game';
import type { BuildReply } from './build-worker';
import workerPath from './build-worker?modulePath';

/**
 * Builds a game in a process of its own. Vite takes the mode from `NODE_ENV`, which Play sets to
 * `development` in this one, and the config of a project is code that can do anything.
 * @param signal Stops the build.
 */
export function runBuild(job: BuildJob, signal: AbortSignal): Promise<BuildResult> {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(workerPath, [], {
      cwd: job.root,
      env: { ...process.env, NODE_ENV: 'production' },
      serviceName: 'Easel Build',
    });
    const stop = (): void => void child.kill();
    signal.addEventListener('abort', stop);
    child.once('spawn', () => child.postMessage(job));
    child.once('message', (reply: BuildReply) => {
      if ('result' in reply) resolve(reply.result);
      else reject(new Error(reply.error));
      stop();
    });
    child.once('exit', (code) => {
      signal.removeEventListener('abort', stop);
      reject(new Error(`The build stopped unexpectedly, with code ${code}.`));
    });
  });
}
