// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showNotification } from './notifications';

const notes = (): HTMLElement[] =>
  Array.from(document.querySelectorAll<HTMLElement>('.notification'));

const firstNote = (): HTMLElement => {
  const note = notes()[0];
  if (!note) throw new Error('no notification is showing');
  return note;
};

describe('showNotification', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stays for 1.5 times the requested time', () => {
    showNotification('saved', 1000);
    vi.advanceTimersByTime(1499);
    expect(notes()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(notes()).toHaveLength(0);
  });

  it('does not disappear while the pointer is over it', () => {
    showNotification('saved', 1000);
    const note = firstNote();
    note.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(60_000);
    expect(notes()).toEqual([note]);
  });

  it('starts the full time again when the pointer leaves', () => {
    showNotification('saved', 1000);
    const note = firstNote();
    note.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(10_000);
    note.dispatchEvent(new Event('pointerleave'));
    vi.advanceTimersByTime(1499);
    expect(notes()).toEqual([note]);
    vi.advanceTimersByTime(1);
    expect(notes()).toHaveLength(0);
  });

  it('is removed at once when clicked', () => {
    showNotification('saved', 1000);
    firstNote().click();
    expect(notes()).toHaveLength(0);
  });
});
