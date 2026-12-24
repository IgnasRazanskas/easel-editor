import type { PackagesInPlay } from '../../../shared/package-play';

/** How long changes wait for more, in milliseconds, as programs can print a lot. */
const WAIT_MS = 200;

/** Tells the Play windows what packages show in them, a few times a second at most. */
export class PlayNews {
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly read: () => PackagesInPlay,
    private readonly send: (state: PackagesInPlay) => void = () => undefined,
  ) {}

  /** Call after every change. */
  readonly changed = (): void => {
    this.timer ??= setTimeout(() => this.flush(), WAIT_MS);
  };

  /** Tells it now, for a game that starts right after. */
  flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.send(this.read());
  }
}
