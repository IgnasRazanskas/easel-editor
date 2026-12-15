import type { EaselBridge } from '../../../shared/ipc';
import type { Editor } from '../core/editor';

/** Plays the open scene as it is now, saved or not. Every time in a window of its own. */
export class PlayController {
  private starting = 0;

  /** @param onStartingChange Called when the first game starts loading and the last is done. */
  constructor(
    private readonly editor: Editor,
    private readonly bridge: EaselBridge | undefined,
    private readonly notify: (message: string) => void,
    private readonly onStartingChange: (isStarting: boolean) => void = () => undefined,
  ) {}

  async play(): Promise<void> {
    if (!this.bridge) {
      this.notify('Playing the game needs the desktop app.');
      return;
    }
    if (this.starting++ === 0) this.onStartingChange(true);
    try {
      await this.bridge.play(this.editor.serialize());
    } catch (error) {
      this.notify(`Could not play: ${String(error)}`);
    } finally {
      if (--this.starting === 0) this.onStartingChange(false);
    }
  }
}
