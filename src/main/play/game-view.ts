import type { BrowserWindow, Input, WebContents, WebPreferences } from 'electron';
import type { EditorGame } from '../../shared/ipc';
import type { LiveRequest } from '../../shared/live-game';
import type { LivePictureRequest } from '../../shared/live-picture';
import type { PlayWindow } from '../claude/editor-tools';
import { playedGame } from '../claude/game-messages';
import { gamePreferences, setUpPlayer } from './game-window';
import type { ServedGame } from './play-server';

interface RunningGame {
  game: ServedGame;
  /** The page of the game, once the Game panel shows it. */
  guest: WebContents | null;
  window: PlayWindow;
}

/**
 * The game of Play in Editor. The Game panel shows it in a `<webview>`, which has a process of its own:
 * a game that freezes or crashes leaves the editor alone. The editor UI makes that element for the
 * address it gets here, and nothing else can be shown in one.
 */
export class GameView {
  private running: RunningGame | null = null;
  /** Goes up with each start and stop, so a slow start notices that it is over. */
  private round = 0;
  /** Whether the user clicked in the game last, instead of in the editor. */
  private isUsed = false;
  /** Whether the game has locked the mouse, as it tells. All keys with Space are for the game then. */
  isMouseLocked = false;

  /**
   * @param host.toggle The user pressed the shortcut of Play in Editor in the game.
   * @param host.fillWindow The user pressed `Shift`+`Space` in the game.
   * @param host.onChange Called when a game starts or stops.
   * @param host.onStopped Called when it was not the editor UI that stopped the game.
   */
  constructor(
    private readonly win: BrowserWindow,
    private readonly host: {
      toggle(): void;
      fillWindow(): void;
      onChange(): void;
      onStopped(): void;
    },
  ) {
    const { webContents } = win;
    webContents.on('will-attach-webview', (event, preferences, { src, partition }) => {
      const game = this.running?.game;
      if (game && src === game.url && partition === game.partition) secure(preferences, game);
      else event.preventDefault();
    });
    webContents.on('did-attach-webview', (_event, guest) => this.attach(guest));
    webContents.on('input-event', (_event, input) => {
      if (isPress(input.type)) this.isUsed = false;
    });
  }

  /** What the AI can read and stop, like a Play window. Null while no game runs. */
  get window(): PlayWindow | null {
    return this.running?.window ?? null;
  }

  /** Whether the user is in the game now. */
  get isFocused(): boolean {
    return this.running !== null && this.isUsed && this.win.isFocused();
  }

  /**
   * Starts a game in place of the one that runs.
   * @returns What to show, or null if it was stopped in the meantime.
   */
  async start(serve: () => Promise<ServedGame>): Promise<EditorGame | null> {
    this.end();
    const round = ++this.round;
    const game = await serve();
    if (round !== this.round || this.win.isDestroyed()) {
      game.remove();
      return null;
    }
    const running: RunningGame = {
      game,
      guest: null,
      window: {
        key: game,
        players: [
          {
            read: () => {
              // The page of the game is in the one of the panel, see `runtime/in-editor.html`.
              const [page] = running.guest?.mainFrame.frames ?? [];
              return page ? playedGame(page).read() : Promise.resolve(null);
            },
          },
        ],
        close: () => {
          if (this.running !== running) return;
          this.end();
          this.host.onStopped();
        },
      },
    };
    this.running = running;
    this.isMouseLocked = false;
    // Without this, the game would nearly stand still while the window is covered, unlike in Play windows.
    this.win.webContents.setBackgroundThrottling(false);
    this.host.onChange();
    return { url: game.url, partition: game.partition };
  }

  /** Call when the editor UI stops showing the game, or cannot anymore. */
  end(): void {
    this.round++;
    const { running } = this;
    if (!running) return;
    this.running = null;
    running.game.remove();
    if (this.win.isDestroyed()) return;
    this.win.webContents.setBackgroundThrottling(true);
    this.host.onChange();
  }

  setPaused(paused: boolean): void {
    this.running?.game.update({ paused });
  }

  step(): void {
    this.running?.game.step();
  }

  /** Asks the game what is in it, for the Hierarchy and the Inspector. */
  ask(session: string, request: LiveRequest): void {
    this.running?.game.ask(session, request);
  }

  /** Tells the game how to draw its picture in the Scene view. */
  look(session: string, request: LivePictureRequest): void {
    this.running?.game.look(session, request);
  }

  /** Starts the game over, also when it crashed. */
  restart(): void {
    const guest = this.running?.guest;
    if (guest && !guest.isDestroyed()) guest.reload();
  }

  private attach(guest: WebContents): void {
    const { running } = this;
    if (!running) return guest.close(); // it was stopped just now
    running.guest = guest;
    setUpPlayer(this.win, guest);
    // Ctrl+S in a game must not save the scene.
    guest.setIgnoreMenuShortcuts(true);
    let isSpaceTaken = false;
    guest.on('before-input-event', (event, input) => {
      if (isPlayShortcut(input, process.platform)) {
        event.preventDefault();
        this.host.toggle();
      } else if (input.type === 'keyDown' && input.code === 'Space') {
        // Only the press counts: a Space that is held stays with whoever got it, whatever Shift does then.
        if (!input.isAutoRepeat) isSpaceTaken = isFillShortcut(input) && !this.isMouseLocked;
        if (!isSpaceTaken) return;
        event.preventDefault();
        if (!input.isAutoRepeat) this.host.fillWindow();
      }
    });
    guest.on('input-event', (_event, input) => {
      if (isPress(input.type) && running === this.running) this.isUsed = true;
    });
  }
}

/** Game code comes from the project. It never gets more than in a Play window. */
function secure(preferences: WebPreferences, game: ServedGame): void {
  delete preferences.preload;
  Object.assign(preferences, gamePreferences(game));
}

const isPress = (type: string): boolean => type === 'mouseDown' || type === 'touchStart';

/** Ctrl+Shift+P, or Cmd+Shift+P on a Mac, like in the menu of the editor. */
export function isPlayShortcut(
  { type, key, control, meta, shift, alt, isAutoRepeat }: Omit<Input, 'modifiers'>,
  platform: string,
): boolean {
  if (type !== 'keyDown' || isAutoRepeat || key.toLowerCase() !== 'p') return false;
  const [needed, other] = platform === 'darwin' ? [meta, control] : [control, meta];
  return needed && !other && shift && !alt;
}

/** `Shift`+`Space`, which fills the window of the editor with a panel. */
export function isFillShortcut({
  type,
  code,
  control,
  meta,
  shift,
  alt,
}: Omit<Input, 'modifiers'>): boolean {
  return type === 'keyDown' && code === 'Space' && shift && !control && !meta && !alt;
}
