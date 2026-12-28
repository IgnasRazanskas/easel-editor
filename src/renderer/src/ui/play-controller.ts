import type { EaselBridge, PlayInstances } from '../../../shared/ipc';
import { withoutLooks } from '../../../shared/object-looks';
import type { Editor } from '../core/editor';
import { missingRequired } from '../core/required-attributes';
import { reasonOf } from './reason-of';

/** How long to wait before games are updated again, in milliseconds, while something is dragged. */
const PAUSE = 50;

/** A scene for a game, with its file, or null if it was never saved. */
export interface SceneToPlay {
  scene: string;
  path: string | null;
}

/**
 * The open scene as it is now, saved or not, once a game would get the files that it loads as they are
 * now too. Tells about empty `@required` attributes of scripts. The game is played all the same.
 */
export async function sceneToPlay(
  editor: Editor,
  notify: (message: string) => void,
  settled: () => Promise<void>,
): Promise<SceneToPlay> {
  const scene = withoutLooks(editor.serialize());
  const { path } = editor.document;
  const [first, ...rest] = missingRequired(editor);
  const more = rest.length > 0 ? ` and ${rest.length} more` : '';
  if (first !== undefined) notify(`Required values are not set: ${first}${more}.`);
  await settled();
  return { scene, path };
}

/**
 * Plays the open scene as it is now, saved or not. Every time in a window of its own. The windows
 * follow what is changed in the scene, until another one is opened.
 */
export class PlayController {
  private starting = 0;
  /** Stands for the open scene, so windows with another one are left alone. */
  private document = crypto.randomUUID();
  /** Whether a window may be showing the open scene. */
  private isPlaying = false;
  private isChanged = false;
  /** Whether a window was opened that can have an older version of the scene than the others. */
  private isNewWindow = false;
  private isUpdating = false;
  /** What the games were updated to last. */
  private sent: string | null = null;
  /** Whether the next update holds the games or lets them go on, if either. */
  private pause: boolean | null = null;
  private pausesGames = false;
  private unwatch: () => void = () => undefined;

  /**
   * @param onStartingChange Called when the first game starts loading and the last is done.
   * @param settled Waits until the game would get materials and other files as they are now.
   * @param open Opens the window with a function. Packages take part in that.
   */
  constructor(
    private readonly editor: Editor,
    private readonly bridge: Pick<EaselBridge, 'play' | 'updatePlay'> | undefined,
    private readonly notify: (message: string) => void,
    private readonly onStartingChange: (isStarting: boolean) => void = () => undefined,
    private readonly settled: () => Promise<void> = () => Promise.resolve(),
    private readonly open = (openWindow: () => Promise<void>): Promise<void> => openWindow(),
  ) {
    editor.events.on('scene-replaced', () => this.watch());
    // The main process shows these files in the games, saved or not.
    for (const { events } of [editor.library.materials, editor.library.postProcessing]) {
      events.on('edited', () => {
        if (!this.isPlaying || !this.pausesGames) return;
        this.pause = true;
        void this.update();
      });
    }
    this.watch();
  }

  /**
   * Whether games wait while the scene is edited, until one of their windows gets the focus. Bodies
   * would fall otherwise while the platforms below them are moved.
   */
  get pauseWhileEditing(): boolean {
    return this.pausesGames;
  }

  set pauseWhileEditing(pauses: boolean) {
    if (pauses === this.pausesGames) return;
    this.pausesGames = pauses;
    if (pauses || !this.isPlaying) return;
    this.pause = false;
    void this.update();
  }

  /** Resolves to true once the window is open. If it cannot be opened, the user was told why. */
  async play(instances: PlayInstances = 1): Promise<boolean> {
    const { bridge } = this;
    if (!bridge) {
      this.notify('Playing the game needs the desktop app.');
      return false;
    }
    if (this.starting++ === 0) this.onStartingChange(true);
    const { document } = this;
    try {
      const { scene, path } = await sceneToPlay(this.editor, this.notify, this.settled);
      await this.open(() => bridge.play(scene, instances, document, path));
      if (document === this.document) {
        if (!this.isPlaying) this.sent = scene;
        this.isPlaying = true;
        // The scene can have changed since, and the new window did not hear about that.
        this.isNewWindow = true;
        void this.update();
      }
      return true;
    } catch (error) {
      this.notify(`Could not play: ${String(error)}`);
      return false;
    } finally {
      if (--this.starting === 0) this.onStartingChange(false);
    }
  }

  /** The scene of the file, which is not what is shown in prefab mode. */
  private watch(): void {
    this.unwatch();
    this.document = crypto.randomUUID();
    this.isPlaying = false;
    this.isChanged = false;
    this.isNewWindow = false;
    this.sent = null;
    this.pause = null;
    this.unwatch = this.editor.documentScene.events.on('change', () => {
      this.isChanged = true;
      void this.update();
    });
  }

  private async update(): Promise<void> {
    if (!this.bridge || this.isUpdating) return;
    this.isUpdating = true;
    try {
      await Promise.resolve(); // one action can change several things
      while (this.isPlaying && (this.isChanged || this.isNewWindow || this.pause !== null)) {
        const { document, isNewWindow } = this;
        let { pause } = this;
        this.isChanged = false;
        this.isNewWindow = false;
        this.pause = null;
        const scene = withoutLooks(this.editor.serialize());
        if (scene !== this.sent) {
          this.sent = scene;
          if (this.pausesGames) pause = true;
          await this.settled();
        } else if (pause === null && !isNewWindow) continue; // for example a new icon in the editor
        const isPlaying = await this.bridge.updatePlay(scene, document, pause);
        // Another scene can have been opened, or another game started, in the meantime.
        if (document === this.document && !isPlaying && this.starting === 0) this.isPlaying = false;
        await new Promise((resolve) => setTimeout(resolve, PAUSE));
      }
    } catch (error) {
      this.isPlaying = false; // so it does not say this for every change
      this.notify(`Could not update the Play windows: ${reasonOf(error)}`);
    } finally {
      this.isUpdating = false;
    }
  }
}
