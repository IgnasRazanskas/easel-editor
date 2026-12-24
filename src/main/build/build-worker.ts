// The process that builds a game, see `run-build.ts`.
import { stripVTControlCharacters } from 'node:util';
import type { BuildResult } from '../../shared/build';
import { buildGame, type BuildHost, type BuildJob } from './build-game';

/** What the process tells the editor. */
export type BuildMessage =
  | { kind: 'progress'; title: string }
  /** It waits for the answer before it replaces anything. */
  | { kind: 'place' }
  | { kind: 'result'; result: BuildResult }
  | { kind: 'error'; error: string };

/** What the editor answers. The first message is the {@link BuildJob}. */
export type BuildAnswer = { kind: 'place' };

const tell = (message: BuildMessage): void => process.parentPort.postMessage(message);
let mayPlace: () => void = () => undefined;

const host: BuildHost = {
  progress: (title) => tell({ kind: 'progress', title }),
  beforePlacing: () =>
    new Promise((resolve) => {
      mayPlace = resolve;
      tell({ kind: 'place' });
    }),
};

process.parentPort.once('message', ({ data: job }) => {
  process.parentPort.on('message', ({ data }) => {
    if ((data as BuildAnswer).kind === 'place') mayPlace();
  });
  buildGame(job as BuildJob, host).then(
    (result) => tell({ kind: 'result', result }),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      tell({ kind: 'error', error: stripVTControlCharacters(message) });
    },
  );
});
