// The process that builds a game, see `run-build.ts`.
import { stripVTControlCharacters } from 'node:util';
import type { BuildResult } from '../../shared/build';
import { buildGame, type BuildJob } from './build-game';

export type BuildReply = { result: BuildResult } | { error: string };

process.parentPort.once('message', ({ data }) => {
  const reply = (message: BuildReply): void => process.parentPort.postMessage(message);
  buildGame(data as BuildJob).then(
    (result) => reply({ result }),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      reply({ error: stripVTControlCharacters(message) });
    },
  );
});
