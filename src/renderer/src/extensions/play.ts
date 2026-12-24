import { reasonOf } from '../ui/reason-of';
import type { Added, Play, PlayStart } from './editor-api';
import type { PackageScope } from './package-scope';

/** Something that a package does before a game starts. */
interface Preparation {
  packageTitle: string;
  scope: PackageScope;
  prepare: (start: PlayStart) => void | Promise<void>;
  /** Aborted when the package takes it away. */
  gone: AbortController;
}

/**
 * Lets packages take part in Play. The windows open at once, and the games in them wait until the
 * packages are done. All windows wait together, for what was started last.
 */
export class PackagePlay {
  private readonly preparations = new Set<Preparation>();
  private readonly starts = new Set<() => void>();
  private readonly stops = new Set<() => void>();
  private round: AbortController | null = null;
  /** What the rounds until now do, so that a package never prepares two games at the same time. */
  private work: Promise<void> = Promise.resolve();
  private windows = 0;
  private _waiting: string | null = null;
  private _failures: readonly string[] = [];

  /** @param tell Tells the Play windows right away what they show now. */
  constructor(private readonly tell: () => void) {}

  /** What the games wait for. Null if they can start. */
  get waiting(): string | null {
    return this._waiting;
  }

  /** What went wrong the last time that packages got ready. */
  get failures(): readonly string[] {
    return this._failures;
  }

  get isPlaying(): boolean {
    return this.windows > 0;
  }

  /** Call with the number of Play windows each time it changes. */
  setWindows(count: number): void {
    const { isPlaying } = this;
    this.windows = count;
    if (isPlaying === this.isPlaying) return;
    for (const listener of [...(this.isPlaying ? this.starts : this.stops)]) listener();
  }

  /** Starts the games now, whatever they wait for. */
  skip(): void {
    this.round?.abort(new Error('Nobody waits for it anymore.'));
  }

  /**
   * Opens a Play window, and has the packages get ready for the game in it.
   * @returns Once the window is open, and its game does not wait anymore.
   */
  async open(openWindow: () => Promise<void>): Promise<void> {
    const round = this.prepare();
    const skip = (): void => {
      if (round === this.round) this.skip();
    };
    try {
      await openWindow();
    } catch (error) {
      skip();
      throw error;
    }
    if (!round || round.signal.aborted) return;
    // The only window can be closed meanwhile.
    if (!this.isPlaying) return skip();
    this.stops.add(skip);
    await aborted(round.signal);
    this.stops.delete(skip);
  }

  add(preparation: Preparation): () => void {
    this.preparations.add(preparation);
    return () => {
      this.preparations.delete(preparation);
      preparation.gone.abort(new Error('The package stopped.'));
    };
  }

  /** @returns What is aborted once the games can start. Null if there is nothing to wait for. */
  private prepare(): AbortController | null {
    const [first] = this.preparations;
    if (!first) return null;
    const previous = this.round;
    const round = new AbortController();
    this.round = round;
    this._failures = [];
    this.wait(`Waiting for ${first.packageTitle}…`);
    // Its windows go on waiting, now for this one.
    previous?.abort(new Error('Play was pressed again.'));
    const { signal } = round;
    signal.addEventListener('abort', () => {
      if (round !== this.round) return; // the next one waits already
      this.round = null;
      this.wait(null);
    });
    const { work } = this;
    this.work = (async () => {
      await work;
      for (const preparation of [...this.preparations]) {
        if (signal.aborted) return;
        await this.run(preparation, round);
      }
      round.abort();
    })();
    return round;
  }

  private async run(
    { packageTitle, scope, prepare, gone }: Preparation,
    round: AbortController,
  ): Promise<void> {
    if (gone.signal.aborted) return;
    const signal = AbortSignal.any([round.signal, gone.signal]);
    this.wait(`Waiting for ${packageTitle}…`);
    const message = (text: string): void => {
      if (!signal.aborted) this.wait(`${packageTitle}: ${text}`);
    };
    try {
      await Promise.race([prepare({ signal, message }), aborted(gone.signal)]);
    } catch (error) {
      // Most of what is stopped fails because of that.
      if (signal.aborted) return;
      scope.report(error);
      this._failures = [...this._failures, `${packageTitle}: ${reasonOf(error)}`];
    }
  }

  private wait(text: string | null): void {
    if (text === this._waiting) return;
    this._waiting = text;
    this.tell();
  }

  /** What one package gets. */
  createPlay(packageTitle: string, scope: PackageScope): Play {
    const listen = (listeners: Set<() => void>, listener: () => void): Added => {
      const run = (): void => void scope.run(listener);
      listeners.add(run);
      return scope.add(() => void listeners.delete(run));
    };
    const isPlaying = (): boolean => this.isPlaying;
    return {
      get isPlaying() {
        return isPlaying();
      },
      before: (prepare) =>
        scope.add(this.add({ packageTitle, scope, prepare, gone: new AbortController() })),
      onStart: (listener) => listen(this.starts, listener),
      onStop: (listener) => listen(this.stops, listener),
    };
  }
}

/** Resolves when a signal is aborted. */
function aborted(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
}
