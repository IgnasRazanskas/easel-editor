import { parentPort, workerData } from 'node:worker_threads';
import { CodeChecker } from './check-code';
import type { CheckResult } from './code-check';

/** Checks the code of a project each time it is asked to, outside of the main thread. */
const checker = new CodeChecker((workerData as { root: string }).root);

parentPort!.on('message', () => {
  let result: CheckResult;
  try {
    result = { problems: checker.check(), failure: null };
  } catch (error) {
    result = { problems: [], failure: (error as Error).message };
  }
  parentPort!.postMessage(result);
});
