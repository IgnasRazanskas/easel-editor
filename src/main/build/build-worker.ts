// The process that builds a game, see `run-build.ts`.
import { stripVTControlCharacters } from 'node:util';
import type { BuildResult } from '../../shared/build';
import { buildGame, type BuildHost, type BuildJob, type MadeStep } from './build-game';

/** What the process tells the editor. */
export type BuildMessage =
  | { kind: 'progress'; title: string }
  /** It waits for the packages, whose code is in the editor. */
  | { kind: 'steps'; game: string; output: string }
  /** It waits for the answer before it replaces anything. */
  | { kind: 'place' }
  | { kind: 'result'; result: BuildResult }
  | { kind: 'error'; error: string };

/** What the editor answers. The first message is the {@link BuildJob}. */
export type BuildAnswer = { kind: 'place' } | { kind: 'steps'; made: MadeStep[] };

const tell = (message: BuildMessage): void => process.parentPort.postMessage(message);
let mayPlace: () => void = () => undefined;
let stepsDone: (made: MadeStep[]) => void = () => undefined;

const host: BuildHost = {
  progress: (title) => tell({ kind: 'progress', title }),
  runSteps: (game, output) =>
    new Promise((resolve) => {
      stepsDone = resolve;
      tell({ kind: 'steps', game, output });
    }),
  beforePlacing: () =>
    new Promise((resolve) => {
      mayPlace = resolve;
      tell({ kind: 'place' });
    }),
};

process.parentPort.once('message', ({ data: job }) => {
  process.parentPort.on('message', ({ data }) => {
    const answer = data as BuildAnswer;
    if (answer.kind === 'place') mayPlace();
    else stepsDone(answer.made);
  });
  buildGame(job as BuildJob, host).then(
    (result) => tell({ kind: 'result', result }),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      tell({ kind: 'error', error: stripVTControlCharacters(message) });
    },
  );
});
