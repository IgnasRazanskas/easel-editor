// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { attachBoxSelect } from './box-select';

/** Rows of 20 pixels high in an area that shows five of them. jsdom has no layout of its own. */
const ROW = 20;
let area: HTMLElement;
let calls: string[];
let onClick: ReturnType<typeof vi.fn<() => void>>;

function place(element: Element, top: () => number, height: number): void {
  element.getBoundingClientRect = () => new DOMRect(0, top(), 100, height);
}

beforeEach(() => {
  area = document.createElement('div');
  for (const [name, value] of Object.entries({
    clientWidth: 100,
    clientHeight: 5 * ROW,
    scrollWidth: 100,
    scrollHeight: 10 * ROW,
  })) {
    Object.defineProperty(area, name, { value });
  }
  place(area, () => 0, 5 * ROW);
  for (let i = 0; i < 8; i++) {
    const row = document.createElement('p');
    row.textContent = String(i);
    row.draggable = true;
    place(row, () => i * ROW - area.scrollTop, ROW);
    area.append(row);
  }
  document.body.replaceChildren(area);
  onClick = vi.fn<() => void>();
  area.addEventListener('click', onClick);
  calls = [];
  attachBoxSelect({
    area,
    items: () => area.querySelectorAll('p'),
    canStart: (target) => target.textContent !== '0',
    begin: () => calls.push('begin'),
    update: (items, additive) =>
      calls.push(items.map((i) => i.textContent).join('') + (additive ? '+' : '')),
    cancel: () => calls.push('cancel'),
  });
});

function pointer(type: string, x: number, y: number, init: PointerEventInit = {}): void {
  const target = type === 'pointerdown' ? area.children[Math.floor(y / ROW)]! : area;
  target.dispatchEvent(
    new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, button: 0, ...init }),
  );
}

function release(): void {
  pointer('pointerup', 0, 0);
  area.click(); // as browsers do
}

const box = (): Element | null => area.querySelector('.marquee');

describe('box selection', () => {
  it('tells which items are in the box, only when that changes', () => {
    pointer('pointerdown', 50, 70);
    pointer('pointermove', 50, 72);
    expect(calls).toEqual([]);
    pointer('pointermove', 40, 50);
    pointer('pointermove', 30, 45);
    pointer('pointermove', 30, 25);
    expect(box()).not.toBeNull();
    pointer('pointermove', 30, 25, { ctrlKey: true });
    expect(calls).toEqual(['begin', '23', '123', '123+']);

    release();
    expect(box()).toBeNull();
    expect(onClick).not.toHaveBeenCalled();
    pointer('pointermove', 30, 90);
    expect(calls).toHaveLength(4);
  });

  it('leaves clicks, other buttons and places where it cannot start alone', () => {
    pointer('pointerdown', 50, 70);
    release();
    expect(onClick).toHaveBeenCalledOnce();

    pointer('pointerdown', 50, 70, { button: 2 });
    pointer('pointermove', 50, 10);
    pointer('pointerdown', 50, 10);
    pointer('pointermove', 50, 70);
    expect(calls).toEqual([]);
  });

  it('does not start on the scrollbar', () => {
    pointer('pointerdown', 105, 70);
    pointer('pointermove', 50, 10);
    expect(calls).toEqual([]);
  });

  it('keeps items from being dragged meanwhile', () => {
    const drag = (): boolean =>
      area.children[3]!.dispatchEvent(new Event('dragstart', { bubbles: true, cancelable: true }));
    expect(drag()).toBe(true);
    pointer('pointerdown', 50, 70);
    expect(drag()).toBe(false);
    release();
    expect(drag()).toBe(true);
  });

  it('goes back on Escape, and ignores the mouse until it is released', () => {
    const shortcuts = vi.fn();
    document.body.addEventListener('keydown', shortcuts);
    pointer('pointerdown', 50, 70);
    pointer('pointermove', 50, 50);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    pointer('pointermove', 50, 10);
    expect(calls).toEqual(['begin', '23', 'cancel']);
    expect(box()).toBeNull();
    expect(shortcuts).not.toHaveBeenCalled();
    release();
    expect(onClick).not.toHaveBeenCalled();
  });

  it('scrolls when the mouse is outside of the area, and selects what appears', async () => {
    pointer('pointerdown', 50, 70);
    pointer('pointermove', 50, 140);
    expect(calls.at(-1)).toBe('3456');
    await vi.waitFor(() => expect(calls.at(-1)).toBe('34567'));
    expect(area.scrollTop).toBeGreaterThan(0);
    release();
  });
});
