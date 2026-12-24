// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionFinder, RECENT_KEY } from './action-finder';
import type { Action } from './actions';

let finder: ActionFinder;
const run = vi.fn();
const action = (label: string, more: Partial<Action> = {}): Action => ({
  label,
  path: ['Edit'],
  run: () => void run(label),
  ...more,
});

const search = () => document.querySelector<HTMLInputElement>('.action-search')!;
const rows = () => [...document.querySelectorAll<HTMLElement>('.action-row')];
const labels = () => rows().map((row) => row.querySelector('.action-label')!.textContent);
const selected = () =>
  rows()
    .filter((row) => row.getAttribute('aria-selected') === 'true')
    .map((row) => row.querySelector('.action-label')!.textContent);

function type(text: string): void {
  search().value = text;
  search().dispatchEvent(new Event('input', { bubbles: true }));
}
function press(key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  search().dispatchEvent(event);
  return event;
}

beforeEach(() => {
  // jsdom has no dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  localStorage.clear();
  run.mockClear();
  finder = new ActionFinder();
});
afterEach(() => finder.close());

describe('ActionFinder', () => {
  it('runs what was searched for, after it is closed', () => {
    const closed = vi.fn(() => expect(run).not.toHaveBeenCalled());
    finder.open([action('Copy'), action('Duplicate')], closed);
    expect(document.activeElement).toBe(search());
    type('dup');
    expect(labels()).toEqual(['Duplicate']);
    expect(press('Enter').defaultPrevented).toBe(true);
    expect(closed).toHaveBeenCalledOnce();
    expect(run.mock.calls).toEqual([['Duplicate']]);
    expect(finder.isOpen).toBe(false);
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('moves with the arrow keys, around the ends', () => {
    finder.open([action('A'), action('B'), action('C')]);
    expect(selected()).toEqual(['A']);
    press('ArrowUp');
    expect(selected()).toEqual(['C']);
    press('ArrowDown');
    press('ArrowDown');
    expect(selected()).toEqual(['B']);
    expect(search().getAttribute('aria-activedescendant')).toBe(rows()[1]!.id);
  });

  it('does not run what cannot be done now', () => {
    finder.open([action('Paste', { disabled: true }), action('Copy')]);
    expect(selected()).toEqual(['Copy']);
    rows()[0]!.click();
    expect(run).not.toHaveBeenCalled();
    expect(finder.isOpen).toBe(true);
  });

  it('keeps its keys from the editor, and closes with Escape', () => {
    const editor = vi.fn();
    window.addEventListener('keydown', editor);
    finder.open([action('Copy')]);
    press('Delete');
    press('Escape');
    window.removeEventListener('keydown', editor);
    expect(editor).not.toHaveBeenCalled();
    expect(finder.isOpen).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('starts with what was used last', () => {
    const actions = [action('A'), action('B'), action('C')];
    finder.open(actions);
    rows()[2]!.click();
    finder.open(actions);
    expect(labels()).toEqual(['C', 'A', 'B']);
    localStorage.setItem(RECENT_KEY, '{');
    finder.open(actions);
    expect(labels()).toEqual(['A', 'B', 'C']);
  });

  it('says so when nothing is found', () => {
    finder.open([action('Copy')]);
    type('zzz');
    expect(document.querySelector('.action-empty')?.textContent).toBe('No actions found');
    press('Enter');
    expect(finder.isOpen).toBe(true);
  });
});
