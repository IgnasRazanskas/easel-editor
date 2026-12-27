import type { EditorPlayBridge } from '../../../shared/ipc';
import { Emitter } from '../core/events';
import type { GamePanel } from './game-panel';
import type { SceneToPlay } from './play-controller';
import { reasonOf } from './reason-of';

export interface EditorPlayOptions {
  /** Undefined outside of the desktop app. */
  bridge: Omit<EditorPlayBridge, 'ask' | 'look' | 'onLive'> | undefined;
  panel: Pick<GamePanel, 'showStarting' | 'show' | 'clear'>;
  /** What to play: the open scene as it is now, saved or not. */
  readScene: () => Promise<SceneToPlay>;
  /** Starts the game with a function. Packages take part in that. */
  open: (start: () => Promise<void>) => Promise<void>;
  /** Brings the Game panel to the front. Returns what brings back the panel that was there. */
  showPanel: () => () => void;
  notify: (message: string) => void;
}

/**
 * Play in Editor: runs one game in the Game panel. It has the scene as it was at the start, and does not
 * follow what is changed in it.
 */
export class EditorPlay {
  readonly events = new Emitter<{ changed: void }>();
  private _state: 'stopped' | 'starting' | 'playing' = 'stopped';
  private _isPaused = false;
  /** Goes up with each start and stop, so a slow start notices that it is over. */
  private round = 0;
  private leavePanel: () => void = () => undefined;

  constructor(private readonly options: EditorPlayOptions) {
    options.bridge?.onStopped(() => this.stop());
  }

  get state(): 'stopped' | 'starting' | 'playing' {
    return this._state;
  }

  get isPaused(): boolean {
    return this._isPaused;
  }

  toggle(): void {
    if (this._state === 'stopped') void this.start();
    else this.stop();
  }

  /** Resolves once the game runs, or was stopped before. If it cannot start, the user was told why. */
  async start(): Promise<void> {
    const { bridge, panel, readScene, open, showPanel, notify } = this.options;
    if (!bridge) return notify('Playing the game needs the desktop app.');
    this.stop();
    const round = ++this.round;
    this.leavePanel = showPanel();
    panel.showStarting();
    this.change('starting');
    try {
      const { scene, path } = await readScene();
      if (round !== this.round) return;
      await open(async () => {
        const game = await bridge.start(scene, path);
        if (!game || round !== this.round) return;
        panel.show(game);
        this.change('playing');
      });
    } catch (error) {
      if (round !== this.round) return;
      this.stop();
      notify(`Could not play: ${reasonOf(error)}`);
    }
  }

  stop(): void {
    if (this._state === 'stopped') return;
    this.round++;
    this.options.panel.clear();
    this.options.bridge?.stop();
    this.leavePanel();
    this.change('stopped');
  }

  setPaused(isPaused: boolean): void {
    if (this._state !== 'playing' || isPaused === this._isPaused) return;
    this.options.bridge?.setPaused(isPaused);
    this.change(this._state, isPaused);
  }

  /** Runs one frame of the game and holds it again. */
  step(): void {
    if (this._state !== 'playing') return;
    if (this._isPaused) this.options.bridge?.step();
    else this.setPaused(true);
  }

  private change(state: 'stopped' | 'starting' | 'playing', isPaused = false): void {
    this._state = state;
    this._isPaused = isPaused;
    this.events.emit('changed', undefined);
  }
}
