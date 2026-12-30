import { screen, type BaseWindow, type Rectangle } from 'electron';
import { getPreferencesFile, readMonitorId } from './preferences';
import { readJson, writeJson } from './projects/json-file';
import { asRecord } from '../shared/records';

/** The windows whose place is remembered: the editor, and those that play the game. */
export type PlacedWindow = 'editor' | 'play';

/** Where a window was, and how large. The bounds are those it has when it does not fill the screen. */
export interface WindowPlace extends Rectangle {
  isMaximized: boolean;
  isFullScreen: boolean;
}

export interface DefaultSize {
  width: number;
  height: number;
  /** Whether that is without the frame of the window. */
  useContentSize?: boolean;
}

/** How much of the title bar has to be on a screen, so that the window can be dragged by it. */
const TITLE_HEIGHT = 32;
const GRIP = { width: 100, height: 16 };
/** Windows adds invisible borders around windows, which are outside of the screen when it is full. */
const BORDERS = 16;
/** Moves and resizes come many times a second. */
const SAVE_DELAY_MS = 300;

/** Look up the display again for each window, as monitors can move or be unplugged. */
function preferredArea(): Rectangle | null {
  const id = readMonitorId(getPreferencesFile());
  if (id === null) return null;
  const monitor = screen.getAllDisplays().find((display) => display.id === id);
  return (monitor ?? screen.getPrimaryDisplay()).workArea;
}

/** For a window with no saved position. Keep useContentSize for the first Play window. */
export function initialBounds(
  size: DefaultSize,
  area = preferredArea(),
): DefaultSize & Partial<Rectangle> {
  return area ? { ...size, ...centerIn(size, area) } : size;
}

function restoreBounds(bounds: Rectangle, area: Rectangle | null): Rectangle {
  if (area) {
    // A reachable title bar alone can leave most of the window on the wrong monitor.
    const visible = overlap(bounds, area);
    if (
      visible.width > 0 &&
      visible.height > 0 &&
      bounds.width - visible.width <= BORDERS &&
      bounds.height - visible.height <= BORDERS
    ) {
      return bounds;
    }
    return centerIn(bounds, area);
  }
  const main = screen.getPrimaryDisplay();
  const others = screen.getAllDisplays().filter(({ id }) => id !== main.id);
  return fitOnScreen(
    bounds,
    [main, ...others].map(({ workArea }) => workArea),
  );
}

/**
 * Puts a window back on a screen if it cannot be reached anymore, such as after its monitor was
 * turned off, and makes it smaller if it is larger than the screens.
 * @param areas What windows can cover of each screen. The first is the main one.
 */
export function fitOnScreen(bounds: Rectangle, areas: readonly Rectangle[]): Rectangle {
  const [main] = areas;
  if (!main) return bounds;
  const title = { ...bounds, height: TITLE_HEIGHT };
  const isReachable = areas.some((area) => {
    const { width, height } = overlap(title, area);
    return width >= GRIP.width && height >= GRIP.height;
  });
  const right = Math.max(...areas.map(({ x, width }) => x + width));
  const bottom = Math.max(...areas.map(({ y, height }) => y + height));
  const fits =
    bounds.width <= right - Math.min(...areas.map(({ x }) => x)) + BORDERS &&
    bounds.height <= bottom - Math.min(...areas.map(({ y }) => y)) + BORDERS;
  if (isReachable && fits) return bounds;

  const covered = areas.map((area) => {
    const { width, height } = overlap(bounds, area);
    return width * height;
  });
  // The main one if it is on none of them.
  return centerIn(bounds, areas[covered.indexOf(Math.max(...covered))] ?? main);
}

function overlap(a: Rectangle, b: Rectangle): { width: number; height: number } {
  return {
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)),
  };
}

function centerIn(size: { width: number; height: number }, area: Rectangle): Rectangle {
  const width = Math.min(size.width, area.width);
  const height = Math.min(size.height, area.height);
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    width,
    height,
  };
}

/** Reads the place of a window from a file. Null if there is none, or if it is not valid. */
export function parsePlace(value: unknown): WindowPlace | null {
  const { x, y, width, height, isMaximized, isFullScreen } = asRecord(value);
  if (!isWhole(x) || !isWhole(y) || !isWhole(width) || !isWhole(height)) return null;
  if (width <= 0 || height <= 0) return null;
  return {
    ...{ x, y, width, height },
    isMaximized: isMaximized === true,
    isFullScreen: isFullScreen === true,
  };
}

const isWhole = (value: unknown): value is number => Number.isInteger(value);

const placers = new WeakMap<BaseWindow, WindowPlacer>();

/** Null for windows whose place is not remembered. */
export function placerOf(win: BaseWindow): WindowPlacer | null {
  return placers.get(win) ?? null;
}

/**
 * Opens a window where it was left, and remembers where the user puts it. The file is one of the
 * user and the computer, not of a project, as every computer has other screens.
 */
export class WindowPlacer {
  private readonly area = preferredArea();
  private win: BaseWindow | null = null;
  private place: WindowPlace | null;
  private timer: NodeJS.Timeout | undefined;
  private isGameFullScreen = false;

  /** @param beside A window that this one opens next to, instead of on top of it. */
  constructor(
    private readonly file: string,
    private readonly name: PlacedWindow,
    private readonly size: DefaultSize,
    beside?: Rectangle,
  ) {
    const saved = parsePlace(asRecord(readJson(file))[name]);
    // One that fills the screen would hide the window that it is next to.
    const place = beside ? { ...beside, isMaximized: false, isFullScreen: false } : saved;
    this.place = place && { ...place, ...restoreBounds(place, this.area) };
  }

  /** What to create the window with. */
  get options(): DefaultSize & Partial<Rectangle> {
    if (!this.place) return initialBounds(this.size, this.area);
    const { x, y, width, height } = this.place;
    return { x, y, width, height };
  }

  /** Call once with the window, before it is shown if it is hidden. */
  attach(win: BaseWindow): void {
    this.win = win;
    placers.set(win, this);
    const { place } = this;
    if (place) {
      const { x, y, width, height } = place;
      // Again, as a window can get another size when it opens on a screen with another scale.
      win.setBounds({ x, y, width, height });
      if (place.isMaximized) win.maximize();
      if (place.isFullScreen) win.setFullScreen(true);
    } else if (this.area) {
      // Include the frame now that we know its size on this display.
      win.setBounds(centerIn(win.getBounds(), this.area));
    }
    // Only what the user changes is saved, not a place that the window got here.
    this.place = this.read();

    const saveSoon = (): void => this.saveSoon();
    win.on('move', saveSoon);
    win.on('resize', saveSoon);
    win.on('maximize', saveSoon);
    win.on('unmaximize', saveSoon);
    win.on('enter-full-screen', saveSoon);
    win.on('leave-full-screen', saveSoon);
    win.on('close', () => this.save());
    win.on('closed', () => clearTimeout(this.timer));
  }

  /** A game that asks for the full screen does so again by itself, so that is not remembered. */
  setGameFullScreen(isFullScreen: boolean): void {
    this.isGameFullScreen = isFullScreen;
    this.saveSoon();
  }

  /** Forgets the place and centers the window at its original size. */
  reset(): void {
    const { win } = this;
    if (!win || win.isDestroyed()) return;
    this.write(undefined);
    if (!win.isFullScreen()) return this.putInMiddle(win);
    // It gets its size from before the full screen right after this event.
    win.once('leave-full-screen', () => setImmediate(() => this.putInMiddle(win)));
    win.setFullScreen(false);
  }

  private putInMiddle(win: BaseWindow): void {
    if (win.isDestroyed()) return;
    if (win.isMaximized()) win.unmaximize();
    const workArea = preferredArea() ?? screen.getPrimaryDisplay().workArea;
    // First to that screen, whose scale the size is for.
    win.setPosition(workArea.x, workArea.y);
    const { width, height, useContentSize } = this.size;
    if (useContentSize) win.setContentSize(width, height);
    else win.setSize(width, height);
    win.setBounds(centerIn(win.getBounds(), workArea));
    this.place = this.read();
  }

  private saveSoon(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), SAVE_DELAY_MS);
  }

  private save(): void {
    clearTimeout(this.timer);
    const place = this.read();
    if (!place || JSON.stringify(place) === JSON.stringify(this.place)) return;
    this.place = place;
    this.write(place);
  }

  /** Null while it cannot be told, such as when the window is minimized. */
  private read(): WindowPlace | null {
    const { win } = this;
    if (!win || win.isDestroyed() || win.isMinimized() || this.isGameFullScreen) return this.place;
    // It goes back to what it was before.
    if (win.isFullScreen() && this.place) return { ...this.place, isFullScreen: true };
    const isMaximized = win.isMaximized();
    // Those that are normal are not the ones of a window at the side of the screen.
    const bounds = isMaximized || win.isFullScreen() ? win.getNormalBounds() : win.getBounds();
    const { x, y, width, height } = bounds;
    return { x, y, width, height, isMaximized, isFullScreen: win.isFullScreen() };
  }

  /** The place is not worth an error message. */
  private write(place: WindowPlace | undefined): void {
    try {
      writeJson(this.file, { ...asRecord(readJson(this.file)), [this.name]: place });
    } catch (error) {
      console.error('The place of the window could not be saved', error);
    }
  }
}
