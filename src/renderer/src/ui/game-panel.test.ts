// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GamePanel } from './game-panel';

const game = { url: 'http://127.0.0.1/play', partition: 'persist:play' };
const onRestart = vi.fn();
let panel: GamePanel;
const page = (): Element | null => panel.frame.querySelector('webview');

beforeEach(() => {
  onRestart.mockClear();
  panel = new GamePanel(onRestart);
  document.body.append(panel.frame);
});

afterEach(() => {
  panel.clear();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it('has the page of the game only while it runs', () => {
  expect(panel.frame.hidden).toBe(true);
  panel.showStarting();
  expect(panel.note.textContent).toBe('Starting…');
  panel.show(game);
  expect(panel.frame.hidden).toBe(false);
  expect(page()!.getAttribute('src')).toBe(game.url);
  expect(page()!.getAttribute('partition')).toBe(game.partition);
  panel.clear();
  expect(page()).toBeNull();
  expect(panel.frame.hidden).toBe(true);
});

it('offers to start a game over that crashed', () => {
  panel.show(game);
  const before = page()!;
  before.dispatchEvent(new Event('render-process-gone'));
  before.dispatchEvent(new Event('render-process-gone'));
  expect(panel.frame.querySelectorAll('[role="alert"]')).toHaveLength(1);
  panel.frame.querySelector('button')!.click();
  expect(onRestart).toHaveBeenCalledOnce();
  expect(panel.frame.querySelector('[role="alert"]')).toBeNull();
  expect(page()).toBe(before);
});

it('gives the game the keys when it is ready, unless the user is somewhere else by then', () => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const ready = (): boolean => {
    page()!.dispatchEvent(new Event('dom-ready'));
    return document.activeElement === page();
  };
  const click = (target: Element): void =>
    void target.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  panel.show(game);
  expect(ready()).toBe(true);
  panel.returnKeys();
  expect(document.activeElement).toBe(document.body);
  expect(ready()).toBe(false); // a script changed
  click(page()!);
  expect(ready()).toBe(true);

  panel.show(game);
  click(document.body);
  expect(ready()).toBe(false);
});

it('leaves the mouse to what is dragged in the editor', () => {
  const passes = (): boolean => panel.frame.classList.contains('lets-pass');
  const send = (type: string, target: EventTarget = document.body): void =>
    void target.dispatchEvent(new Event(type, { bubbles: true }));
  send('pointerdown');
  expect(passes()).toBe(false); // nothing runs

  panel.show(game);
  send('pointerdown', page()!);
  expect(passes()).toBe(false);
  send('pointerdown');
  expect(passes()).toBe(true);
  send('pointerup');
  expect(passes()).toBe(false);

  // A file from the Project panel.
  send('pointerdown');
  send('dragstart');
  send('pointercancel');
  expect(passes()).toBe(true);
  send('dragend');
  expect(passes()).toBe(false);

  send('pointerdown');
  panel.clear();
  expect(passes()).toBe(false);
});
