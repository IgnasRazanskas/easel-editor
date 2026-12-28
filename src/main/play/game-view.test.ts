import type { BrowserWindow, WebContents } from 'electron';
import { EventEmitter } from 'node:events';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ Menu: {} }));
vi.mock('../window', () => ({ APP_ICON: '', openLinksInBrowser: () => undefined }));
const { GameView, isFillShortcut, isPlayShortcut } = await import('./game-view');

class Page extends EventEmitter {
  setBackgroundThrottling = vi.fn();
  reload = vi.fn();
  close = vi.fn();
  setIgnoreMenuShortcuts = vi.fn();
  isDestroyed = (): boolean => false;
  isDevToolsOpened = (): boolean => false;
  executeJavaScript = vi.fn(() => Promise.resolve([]));
}

let editor: Page;
let guest: Page;
let isFocused: boolean;
let view: InstanceType<typeof GameView>;
const host = {
  toggle: vi.fn(),
  fillWindow: vi.fn(),
  onChange: vi.fn(),
  onStopped: vi.fn(),
};
const game = {
  url: 'http://127.0.0.1:20000/__easel/play/a',
  partition: 'persist:play-a-1',
  update: vi.fn(),
  step: vi.fn(),
  ask: vi.fn(),
  look: vi.fn(),
  isMouseLocked: () => false,
  remove: vi.fn(),
};
const click = { type: 'mouseDown' };

beforeEach(() => {
  vi.clearAllMocks();
  editor = new Page();
  guest = new Page();
  isFocused = true;
  const win = { webContents: editor, isDestroyed: () => false, isFocused: () => isFocused };
  view = new GameView(win as unknown as BrowserWindow, host);
});

/** Starts the game and shows it, like the Game panel does. */
async function play(): Promise<void> {
  await view.start(() => Promise.resolve(game));
  editor.emit('did-attach-webview', {}, guest as unknown as WebContents);
}

it('shows nothing but the game that runs, without what the editor has', async () => {
  const attach = (params: object): { isAllowed: boolean; preferences: object } => {
    const event = { preventDefault: vi.fn() };
    const preferences = { preload: 'C:\\preload.js', nodeIntegration: true };
    editor.emit('will-attach-webview', event, preferences, params);
    return { isAllowed: event.preventDefault.mock.calls.length === 0, preferences };
  };
  const { url: src, partition } = game;
  expect(attach({ src, partition }).isAllowed).toBe(false);
  expect(await view.start(() => Promise.resolve(game))).toEqual({ url: src, partition });
  expect(attach({ src: 'https://example.com', partition }).isAllowed).toBe(false);
  expect(attach({ src, partition: 'persist:other' }).isAllowed).toBe(false);
  const { isAllowed, preferences } = attach({ src, partition });
  expect(isAllowed).toBe(true);
  expect(preferences).toMatchObject({ sandbox: true, nodeIntegration: false });
  expect(preferences).not.toHaveProperty('preload');

  view.end();
  expect(game.remove).toHaveBeenCalledOnce();
  expect(attach({ src, partition }).isAllowed).toBe(false);
  expect(host.onChange).toHaveBeenCalledTimes(2);
  expect(host.onStopped).not.toHaveBeenCalled();
});

it('does not start a game that was stopped while the server got ready', async () => {
  let serve = (): void => undefined;
  const started = view.start(async () => {
    await new Promise<void>((resolve) => (serve = resolve));
    return game;
  });
  view.end();
  serve();
  expect(await started).toBeNull();
  expect(game.remove).toHaveBeenCalledOnce();
  expect(view.window).toBeNull();
});

it('tells the editor when something else closes the game, but not for one from before', async () => {
  await play();
  const first = view.window!;
  await play();
  first.close();
  expect(host.onStopped).not.toHaveBeenCalled();
  view.window!.close();
  expect(host.onStopped).toHaveBeenCalledOnce();
  expect(view.window).toBeNull();
});

it('knows whether the user is in the game, for files that the game opens', async () => {
  await play();
  expect(view.isFocused).toBe(false);
  guest.emit('input-event', {}, click);
  expect(view.isFocused).toBe(true);
  isFocused = false;
  expect(view.isFocused).toBe(false);
  isFocused = true;
  editor.emit('input-event', {}, click);
  expect(view.isFocused).toBe(false);
});

it('leaves the keys to the game, except for the ones that stop it', async () => {
  await play();
  expect(guest.setIgnoreMenuShortcuts).toHaveBeenCalledWith(true);
  const event = { preventDefault: vi.fn() };
  const input = { type: 'keyDown', key: 's', code: 'KeyS', shift: false, alt: false };
  const isMac = process.platform === 'darwin';
  const keys = { ...input, control: !isMac, meta: isMac };
  guest.emit('before-input-event', event, keys);
  expect(event.preventDefault).not.toHaveBeenCalled();
  guest.emit('before-input-event', event, { ...keys, key: 'P', code: 'KeyP', shift: true });
  expect(event.preventDefault).toHaveBeenCalledOnce();
  expect(host.toggle).toHaveBeenCalledOnce();
});

it('gives Shift+Space to the editor, not to the game', async () => {
  await play();
  const space = { code: 'Space', key: ' ', shift: true, control: false, meta: false, alt: false };
  const isTaken = (changes: object): boolean => {
    const event = { preventDefault: vi.fn() };
    guest.emit('before-input-event', event, { ...space, type: 'keyDown', ...changes });
    return event.preventDefault.mock.calls.length > 0;
  };
  expect(isTaken({ shift: false })).toBe(false);
  // Shift comes too late for a jump that is held.
  expect(isTaken({ isAutoRepeat: true })).toBe(false);
  expect(host.fillWindow).not.toHaveBeenCalled();
  expect(isTaken({})).toBe(true);
  // Letting go of Shift first makes no jump of it.
  expect(isTaken({ isAutoRepeat: true, shift: false })).toBe(true);
  // Space alone is the game's again, even if the release was missed.
  expect(isTaken({ shift: false })).toBe(false);
  expect(isTaken({ type: 'keyUp', shift: false })).toBe(false);
  expect(host.fillWindow).toHaveBeenCalledOnce();
});

it('leaves Shift+Space to a game that has locked the mouse', async () => {
  await play();
  const press = (): boolean => {
    const event = { preventDefault: vi.fn() };
    const input = { type: 'keyDown', code: 'Space', key: ' ', shift: true };
    guest.emit('before-input-event', event, { ...input, control: false, meta: false, alt: false });
    return event.preventDefault.mock.calls.length > 0;
  };
  view.isMouseLocked = true;
  expect(press()).toBe(false);
  expect(host.fillWindow).not.toHaveBeenCalled();
  view.isMouseLocked = false; // after Esc
  expect(press()).toBe(true);
  expect(host.fillWindow).toHaveBeenCalledOnce();
  view.isMouseLocked = true;
  await play();
  expect(press()).toBe(true); // another game, which has not locked it
});

it('takes no other chord with Space for that', () => {
  const keys = { type: 'keyDown', code: 'Space', shift: true, control: false, meta: false };
  const isShortcut = (changes: object): boolean =>
    isFillShortcut({ ...keys, alt: false, ...changes } as never);
  expect(isShortcut({})).toBe(true);
  expect(isShortcut({ control: true })).toBe(false);
  expect(isShortcut({ meta: true })).toBe(false);
  expect(isShortcut({ alt: true })).toBe(false);
});

it('knows its shortcut', () => {
  const keys = { type: 'keyDown', key: 'P', control: true, shift: true, alt: false, meta: false };
  const isShortcut = (changes: object, platform = 'win32'): boolean =>
    isPlayShortcut({ ...keys, ...changes } as never, platform);
  expect(isShortcut({})).toBe(true);
  expect(isShortcut({ shift: false })).toBe(false);
  expect(isShortcut({ alt: true })).toBe(false);
  expect(isShortcut({ type: 'keyUp' })).toBe(false);
  expect(isShortcut({ isAutoRepeat: true })).toBe(false);
  expect(isShortcut({}, 'darwin')).toBe(false);
  expect(isShortcut({ control: false, meta: true }, 'darwin')).toBe(true);
});

it('starts a game that crashed over', async () => {
  view.restart();
  await play();
  view.restart();
  expect(guest.reload).toHaveBeenCalledOnce();
});
