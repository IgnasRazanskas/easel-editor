import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createGameWindow } from './game-window';

const { views, resetWindow } = vi.hoisted(() => ({
  views: [] as FakeView[],
  resetWindow: vi.fn(),
}));

interface FakeView {
  bounds: { x: number; y: number; width: number; height: number };
  webContents: {
    emit(name: string, ...args: unknown[]): void;
    focus: ReturnType<typeof vi.fn>;
  };
}

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events');
  class WebContentsView {
    bounds = { x: 0, y: 0, width: 0, height: 0 };
    webContents = Object.assign(new EventEmitter(), {
      focus: vi.fn(),
      loadURL: () => Promise.resolve(),
    });
    constructor() {
      views.push(this);
    }
    setBounds(bounds: typeof this.bounds): void {
      this.bounds = bounds;
    }
    getBounds(): typeof this.bounds {
      return this.bounds;
    }
  }
  class BaseWindow extends EventEmitter {
    contentView = Object.assign(new EventEmitter(), {
      addChildView: () => undefined,
      // 1000 for the two games, and the divider.
      getBounds: () => ({ x: 0, y: 0, width: 1006, height: 600 }),
    });
    removeMenu(): void {}
  }
  return { BaseWindow, BrowserWindow: BaseWindow, Menu: {}, WebContentsView };
});
vi.mock('../window-place', () => ({
  WindowPlacer: class {
    options = {};
    attach(): void {}
  },
  placerOf: () => ({ reset: resetWindow }),
}));
vi.mock('../window', () => ({ APP_ICON: '', openLinksInBrowser: () => undefined }));

const savePlaySplit = vi.fn();
let isMouseLocked = false;

/** Opens a window with two players, whose split was left at 30%. */
function open(): { left: FakeView; divider: FakeView; mouse: (...event: Mouse) => void } {
  const player = { partition: 'p', url: 'http://localhost/', isMouseLocked: () => isMouseLocked };
  const settings = { readPlaySplit: () => 0.3, savePlaySplit };
  createGameWindow([player, player] as never, undefined, settings, 'windows.json');
  const [left, , divider] = views as [FakeView, FakeView, FakeView];
  const mouse = (type: string, button: string, x: number): void =>
    divider.webContents.emit('before-mouse-event', {}, { type, button, x });
  return { left, divider, mouse };
}

type Mouse = [type: string, button: string, x: number];

beforeEach(() => {
  views.length = 0;
  savePlaySplit.mockClear();
});

describe('the divider of a Play window', () => {
  it('starts where it was left, and saves where it is dragged', () => {
    const { left, mouse } = open();
    expect(left.bounds.width).toBe(300);
    mouse('mouseDown', 'left', 2);
    mouse('mouseMove', 'left', 402);
    expect(left.bounds.width).toBe(700);
    expect(savePlaySplit).toHaveBeenLastCalledWith(0.7);
  });

  it('goes back to the middle with a right click, also during a drag', () => {
    const { left, mouse } = open();
    mouse('mouseDown', 'right', 2);
    mouse('mouseUp', 'right', 2);
    expect(left.bounds.width).toBe(500);
    expect(left.webContents.focus).toHaveBeenCalled();
    expect(savePlaySplit).toHaveBeenLastCalledWith(0.5);

    mouse('mouseDown', 'left', 2);
    mouse('mouseMove', 'left', 202);
    mouse('mouseDown', 'right', 202);
    mouse('mouseMove', 'left', 302);
    expect(left.bounds.width).toBe(500);
    expect(savePlaySplit).toHaveBeenLastCalledWith(0.5);
  });
});

it('puts the window back with Ctrl+R, unless the game has locked the mouse', () => {
  const { left } = open();
  const input = { type: 'keyDown', key: 'r', code: 'KeyR', control: true };
  const press = (): boolean => {
    const event = { preventDefault: vi.fn() };
    left.webContents.emit('before-input-event', event, input);
    return event.preventDefault.mock.calls.length > 0;
  };
  expect(press()).toBe(true);
  expect(resetWindow).toHaveBeenCalledOnce();
  isMouseLocked = true;
  expect(press()).toBe(false);
  expect(resetWindow).toHaveBeenCalledOnce();
});
