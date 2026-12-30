import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BaseWindow, Rectangle } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPreferencesFile, savePreferences } from './preferences';

const MAIN = { x: 0, y: 0, width: 1920, height: 1040 };
const SECOND = { x: 1920, y: 0, width: 2560, height: 1400 };
let areas: Rectangle[];
vi.mock('electron', () => ({
  app: { getPath: () => folder },
  screen: {
    getPrimaryDisplay: () => ({ id: 0, workArea: areas[0] }),
    getAllDisplays: () => areas.map((workArea, id) => ({ id, workArea })),
  },
}));
const { fitOnScreen, initialBounds, parsePlace, WindowPlacer } = await import('./window-place');

class FakeWindow extends EventEmitter {
  normal: Rectangle = { x: 0, y: 0, width: 0, height: 0 };
  state = { maximized: false, full: false, minimized: false };
  isDestroyed = (): boolean => false;
  isMinimized = (): boolean => this.state.minimized;
  isMaximized = (): boolean => this.state.maximized && !this.state.full;
  isFullScreen = (): boolean => this.state.full;
  getNormalBounds = (): Rectangle => this.normal;
  getBounds = (): Rectangle => (this.isMaximized() || this.state.full ? MAIN : this.normal);
  setBounds = (bounds: Rectangle): void => this.change({ ...bounds });
  setPosition = (x: number, y: number): void => this.change({ x, y });
  setSize = (width: number, height: number): void => this.change({ width, height });
  setContentSize = (width: number, height: number): void =>
    this.change({ width: width + 16, height: height + 39 });
  maximize = (): void => this.become('maximized', true, 'maximize');
  unmaximize = (): void => this.become('maximized', false, 'unmaximize');
  setFullScreen = (full: boolean): void =>
    this.become('full', full, full ? 'enter-full-screen' : 'leave-full-screen');

  private change(bounds: Partial<Rectangle>): void {
    this.normal = { ...this.normal, ...bounds };
    this.emit('resize');
  }
  private become(state: 'maximized' | 'full', is: boolean, event: string): void {
    this.state[state] = is;
    this.emit(event);
  }
}

let folder: string;
let file: string;
const saved = (): unknown => JSON.parse(readFileSync(file, 'utf8'));
const place = { x: 2000, y: 100, width: 1500, height: 1000 };
const normal = { isMaximized: false, isFullScreen: false };

function open(beside?: Rectangle): { win: FakeWindow; placer: InstanceType<typeof WindowPlacer> } {
  const size = { width: 1280, height: 720, useContentSize: true };
  const placer = new WindowPlacer(file, 'play', size, beside);
  const win = new FakeWindow();
  const { x = 300, y = 200, width, height, useContentSize } = placer.options;
  win.normal = { x, y, width, height };
  if (useContentSize) win.setContentSize(width, height);
  placer.attach(win as unknown as BaseWindow);
  return { win, placer };
}

beforeEach(() => {
  vi.useFakeTimers();
  areas = [MAIN, SECOND];
  folder = mkdtempSync(join(tmpdir(), 'easel-place-'));
  file = join(folder, 'windows.json');
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(folder, { recursive: true });
});

describe('fitOnScreen', () => {
  it('leaves a window that can be reached where it is', () => {
    for (const bounds of [
      place,
      { x: -8, y: -8, width: 1936, height: 1056 },
      { x: 1500, y: 100, width: 1000, height: 700 }, // on both screens
      { x: -700, y: 900, width: 1000, height: 700 },
    ]) {
      expect(fitOnScreen(bounds, [MAIN, SECOND])).toEqual(bounds);
    }
  });

  it('brings back a window from a monitor that is gone, or whose title bar is off the screen', () => {
    expect(fitOnScreen(place, [MAIN])).toEqual({ x: 210, y: 20, width: 1500, height: 1000 });
    expect(fitOnScreen({ x: 2000, y: -300, width: 1000, height: 600 }, [MAIN, SECOND])).toEqual({
      ...{ x: 2700, y: 400, width: 1000, height: 600 },
    });
  });

  it('makes a window fit on a smaller screen', () => {
    expect(fitOnScreen({ x: 0, y: 0, width: 2500, height: 1300 }, [MAIN])).toEqual(MAIN);
  });
});

it('reads only places that are valid', () => {
  expect(parsePlace({ ...place, isMaximized: true })).toEqual({
    ...place,
    isMaximized: true,
    isFullScreen: false,
  });
  for (const value of [undefined, 'x', {}, { ...place, x: 'a' }, { ...place, width: 0 }]) {
    expect(parsePlace(value)).toBeNull();
  }
});

describe('WindowPlacer', () => {
  it('centers new windows on the selected monitor and uses the latest choice for reset', () => {
    const size = { width: 1040, height: 600 };
    expect(initialBounds(size)).toEqual(size);
    areas[1] = { ...SECOND, x: -2560, y: -300 };
    savePreferences(getPreferencesFile(), { monitorId: 1 });
    expect(initialBounds(size)).toEqual({ ...size, x: -1800, y: 100 });
    const { win, placer } = open();
    expect(win.normal).toEqual({ x: -1928, y: 21, width: 1296, height: 759 });
    win.setBounds(place);
    placer.reset();
    vi.runAllTimers();
    expect(win.normal).toEqual({ x: -1928, y: 21, width: 1296, height: 759 });
    savePreferences(getPreferencesFile(), { monitorId: 0 });
    placer.reset();
    expect(win.normal).toEqual({ x: 312, y: 141, width: 1296, height: 759 });
  });

  it('overrides saved and cascaded positions on other monitors but keeps size and state', () => {
    savePreferences(getPreferencesFile(), { monitorId: 0 });
    writeFileSync(
      file,
      JSON.stringify({ play: { ...place, isMaximized: true, isFullScreen: true } }),
    );
    const { win } = open();
    expect(win.normal).toEqual({ x: 210, y: 20, width: 1500, height: 1000 });
    expect(win.state).toMatchObject({ maximized: true, full: true });
    expect(open({ ...place, x: 1700 }).win.normal).toEqual(win.normal);
    expect(open(SECOND).win.normal).toEqual(MAIN);
    const beside = { x: 50, y: 60, width: 900, height: 700 };
    expect(open(beside).win.normal).toEqual(beside);
  });

  it('uses the primary monitor while disconnected and restores the chosen monitor when back', () => {
    savePreferences(getPreferencesFile(), { monitorId: 1 });
    writeFileSync(file, JSON.stringify({ editor: place }));
    const editor = () => new WindowPlacer(file, 'editor', { width: 1440, height: 900 }).options;
    expect(editor()).toEqual(place);
    areas[1] = { ...SECOND, x: -2560 };
    expect(editor()).toEqual({ ...place, x: -2030, y: 200 });
    areas = [MAIN, { ...SECOND, x: 0, y: -1400 }];
    expect(editor()).toEqual({ ...place, x: 530, y: -1200 });
    areas = [MAIN];
    expect(editor()).toEqual({ ...place, x: 210, y: 20 });
    areas.push(SECOND);
    expect(editor()).toEqual(place);
  });

  it('opens a window where it was left, and keeps the places of others', () => {
    writeFileSync(file, JSON.stringify({ editor: { ...place, ...normal } }));
    open().win.setBounds(place);
    vi.runAllTimers();
    expect(saved()).toEqual({ editor: { ...place, ...normal }, play: { ...place, ...normal } });
    expect(open().win.normal).toEqual(place);
    areas = [MAIN];
    expect(open().win.normal).toEqual({ x: 210, y: 20, width: 1500, height: 1000 });
  });

  it('remembers the full screen of a maximized window', () => {
    const { win } = open();
    win.setBounds(place);
    win.maximize();
    vi.runAllTimers();
    win.setFullScreen(true);
    win.emit('close');
    expect(saved()).toEqual({ play: { ...place, isMaximized: true, isFullScreen: true } });
    expect(open().win.state).toMatchObject({ maximized: true, full: true });
  });

  it('does not remember the full screen of a game, or a minimized window', () => {
    const { win, placer } = open();
    win.setBounds(place);
    vi.runAllTimers();
    placer.setGameFullScreen(true);
    win.setFullScreen(true);
    vi.runAllTimers();
    win.setFullScreen(false);
    placer.setGameFullScreen(false);
    win.state.minimized = true;
    win.setBounds({ x: -32000, y: -32000, width: 160, height: 28 });
    vi.runAllTimers();
    expect(saved()).toEqual({ play: { ...place, ...normal } });
  });

  it('opens next to another window, which is not remembered until the user moves it', () => {
    const beside = { x: 100, y: 100, width: 800, height: 600 };
    writeFileSync(file, JSON.stringify({ play: { ...place, isMaximized: true } }));
    const { win } = open(beside);
    expect(win.normal).toEqual(beside);
    expect(win.state.maximized).toBe(false);
    win.emit('close');
    expect(saved()).toEqual({ play: { ...place, isMaximized: true } });
  });

  it('goes back to the middle of the main screen, in the first size', () => {
    writeFileSync(
      file,
      JSON.stringify({ play: { ...place, isMaximized: true, isFullScreen: true } }),
    );
    const { win, placer } = open();
    placer.reset();
    vi.runAllTimers();
    expect(win.state).toMatchObject({ maximized: false, full: false });
    expect(win.normal).toEqual({ x: 312, y: 141, width: 1296, height: 759 });
    win.emit('close');
    expect(saved()).toEqual({});
  });
});
