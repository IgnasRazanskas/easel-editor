import type { EaselBridge, PlayInstances } from '../../../shared/ipc';
import type { Editor } from '../core/editor';

/** Plays the open scene as it is now, saved or not. Every time in a window of its own. */
export class PlayController {
  private starting = 0;

  /**
   * @param onStartingChange Called when the first game starts loading and the last is done.
   * @param settled Waits until the materials and other files that the game loads are written.
   */
  constructor(
    private readonly editor: Editor,
    private readonly bridge: Pick<EaselBridge, 'play'> | undefined,
    private readonly notify: (message: string) => void,
    private readonly onStartingChange: (isStarting: boolean) => void = () => undefined,
    private readonly settled: () => Promise<void> = () => Promise.resolve(),
  ) {}

  async play(instances: PlayInstances = 1): Promise<void> {
    if (!this.bridge) {
      this.notify('Playing the game needs the desktop app.');
      return;
    }
    if (this.starting++ === 0) this.onStartingChange(true);
    try {
      const scene = this.editor.serialize();
      await this.settled();
      await this.bridge.play(scene, instances);
    } catch (error) {
      this.notify(`Could not play: ${String(error)}`);
    } finally {
      if (--this.starting === 0) this.onStartingChange(false);
    }
  }
}
