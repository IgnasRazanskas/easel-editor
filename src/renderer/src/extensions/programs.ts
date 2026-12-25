import type { ProgramsBridge } from '../../../shared/ipc';
import {
  joined,
  lastOf,
  RUN_PREFIX,
  type ProgramCommand,
  type ProgramEnd,
  type ProgramOutput,
  type ProgramState,
  type ProgramUpdate,
} from '../../../shared/programs';
import { reasonOf } from '../ui/reason-of';
import type { Added, Program, ProgramOptions, Programs, RunResult } from './editor-api';
import type { PackageScope } from './package-scope';

/** How much of the output of a program that somebody waits for is kept, in characters. */
const MAX_RESULT = 10_000_000;
/** The same for a program in the background, as in the main process. */
const MAX_OUTPUT = 50_000;

/** What the main process says about programs, for all packages of the window. */
export class ProgramUpdates {
  private readonly listeners = new Map<string, Set<(update: ProgramUpdate) => void>>();

  constructor(readonly bridge: ProgramsBridge | undefined) {
    bridge?.onUpdate((update) => {
      for (const listener of [...(this.listeners.get(update.key) ?? [])]) listener(update);
    });
    bridge?.onDownload(({ id, part }) => this.downloads.get(id)?.(part));
  }

  /** What to call with how far each download is, by their ids. */
  readonly downloads = new Map<string, (part: number) => void>();

  listen(key: string, listener: (update: ProgramUpdate) => void): () => void {
    const listeners = this.listeners.get(key) ?? new Set();
    this.listeners.set(key, listeners.add(listener));
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.listeners.delete(key);
    };
  }
}

type OutputListener = (text: string, isError: boolean) => void;

/** Follows one program, from what is known of it on. */
class ProgramView {
  readonly outputs = new Set<OutputListener>();
  readonly ends = new Set<() => void>();
  pieces: ProgramOutput[] = [];
  end: ProgramEnd | null = null;
  private count = 0;
  /** What came before it is known where to go on. */
  private waiting: ProgramUpdate[] | null = [];

  constructor(
    private readonly scope: PackageScope,
    private readonly max: number,
  ) {}

  readonly update = (update: ProgramUpdate): void => {
    if (this.waiting) return void this.waiting.push(update);
    if (this.end) return; // about another one that was started under the same id
    const { output, count, end } = update;
    const fresh = output.slice(Math.max(0, output.length - (count - this.count)));
    this.count = Math.max(this.count, count);
    this.pieces = lastOf(joined([...this.pieces, ...fresh]), this.max);
    for (const { text, isError } of fresh) {
      for (const listener of [...this.outputs]) this.scope.run(() => listener(text, isError));
    }
    if (!end) return;
    this.end = end;
    for (const listener of [...this.ends]) this.scope.run(listener);
  };

  /** Goes on from a state, or from the start of the program. */
  begin({ output, count, end }: ProgramState = { output: [], count: 0, end: null }): void {
    Object.assign(this, { pieces: output, count, end });
    const { waiting } = this;
    this.waiting = null;
    for (const update of waiting ?? []) this.update(update);
  }
}

/** The programs of one package. */
export function createPrograms(
  packageName: string,
  scope: PackageScope,
  updates: ProgramUpdates,
  check: () => void,
): Programs {
  /** Throws if the package may not, or cannot here. */
  const need = (): ProgramsBridge => {
    check();
    if (!updates.bridge) throw new Error('Programs need the desktop app.');
    return updates.bridge;
  };

  const follow = (id: string, max: number): { view: ProgramView; leave: () => void } => {
    const view = new ProgramView(scope, max);
    const added = scope.add(updates.listen(`${packageName}/${id}`, view.update));
    return { view, leave: () => added.remove() };
  };

  const programOf = (id: string, view: ProgramView): Program => ({
    id,
    get isRunning() {
      return view.end === null;
    },
    get exitCode() {
      return view.end?.code ?? null;
    },
    get problem() {
      return view.end?.problem ?? null;
    },
    get output() {
      return view.pieces;
    },
    onOutput: (listener) => addTo(view.outputs, listener, scope),
    onEnd: (listener) => addTo(view.ends, listener, scope),
    write: (text) => plainly(need().write(packageName, id, text)),
    stop: () => plainly(need().stop(packageName, id)),
  });

  return {
    find: async (name) => plainly(need().find(packageName, name)),
    async run(options) {
      const { signal, input = '', onOutput } = options;
      const bridge = need();
      signal?.throwIfAborted();
      const id = RUN_PREFIX + crypto.randomUUID();
      const { view, leave } = follow(id, MAX_RESULT);
      if (onOutput) view.outputs.add(onOutput);
      const ended = new Promise<void>((resolve) => view.ends.add(resolve));
      const stop = (): void => void bridge.stop(packageName, id).catch(console.error);
      // Whoever waits for it is gone with the package.
      let isOver = false;
      const stopping = scope.add(() => {
        if (!isOver) stop();
      });
      try {
        await plainly(bridge.start(packageName, id, commandOf(options, input)));
        view.begin();
        signal?.addEventListener('abort', stop);
        if (signal?.aborted) stop();
        await ended;
      } finally {
        isOver = true;
        stopping.remove();
        signal?.removeEventListener('abort', stop);
        leave();
      }
      signal?.throwIfAborted();
      const textOf = (isError: boolean): string =>
        view.pieces
          .filter((piece) => piece.isError === isError)
          .map(({ text }) => text)
          .join('');
      const result: RunResult = {
        exitCode: view.end!.code,
        problem: view.end!.problem,
        output: textOf(false),
        errors: textOf(true),
      };
      return result;
    },
    async start(options) {
      const { id, onOutput } = options;
      const bridge = need();
      if (!/^[\w-]+$/.test(id)) {
        throw new Error(`"${id}" is no id for a program: use letters, digits, - and _.`);
      }
      const { view, leave } = follow(id, MAX_OUTPUT);
      if (onOutput) view.outputs.add(onOutput);
      try {
        await plainly(bridge.start(packageName, id, commandOf(options, null)));
      } catch (error) {
        leave();
        throw error;
      }
      view.begin();
      return programOf(id, view);
    },
    async get(id) {
      const bridge = need();
      const { view, leave } = follow(id, MAX_OUTPUT);
      const state = await plainly(bridge.read(packageName, id));
      if (!state) {
        leave();
        return null;
      }
      view.begin(state);
      return programOf(id, view);
    },
    async download({ files, signal, onProgress }) {
      const bridge = need();
      signal?.throwIfAborted();
      const id = crypto.randomUUID();
      const stop = (): void => void bridge.stopDownload(packageName, id).catch(console.error);
      if (onProgress) updates.downloads.set(id, (part) => scope.run(() => onProgress(part)));
      signal?.addEventListener('abort', stop);
      try {
        return await plainly(bridge.download(packageName, id, files));
      } catch (error) {
        signal?.throwIfAborted();
        throw error;
      } finally {
        updates.downloads.delete(id);
        signal?.removeEventListener('abort', stop);
      }
    },
  };
}

function commandOf(options: ProgramOptions, input: string | null): ProgramCommand {
  const { command, args = [], folder = '', env = {} } = options;
  return { command, args: args.map(String), folder, env: { ...env }, input };
}

function addTo<T>(listeners: Set<T>, listener: T, scope: PackageScope): Added {
  listeners.add(listener);
  return scope.add(() => void listeners.delete(listener));
}

/** The answer of the main process, with errors as they are thrown there. */
export async function plainly<T>(answer: Promise<T>): Promise<T> {
  try {
    return await answer;
  } catch (error) {
    throw new Error(reasonOf(error), { cause: error });
  }
}
