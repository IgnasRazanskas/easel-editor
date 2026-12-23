import { closeContextMenu, showInLayer } from './context-menu';
import { h } from './dom';

export interface RadialItem {
  label: string;
  disabled?: boolean;
  action: () => void;
}

/** How far from the middle the pointer has to be to point at an item, in pixels. */
const DEAD_ZONE_PX = 24;
/** Where the items are from the middle, clockwise from the top, like Blender's pie menus. */
const OFFSETS: readonly (readonly [number, number])[] = [
  [0, -120],
  [125, -72],
  [175, 0],
  [125, 72],
  [0, 120],
  [-125, 72],
  [-175, 0],
  [-125, -72],
];
/** Room that the menu takes to each side of its middle. */
const REACH_X = 265;
const REACH_Y = 140;

/** Which of the eight directions a point is in from the middle, or null if it is too close. */
export function directionOf(dx: number, dy: number): number | null {
  if (Math.hypot(dx, dy) < DEAD_ZONE_PX) return null;
  const eighths = Math.round(Math.atan2(dx, -dy) / (Math.PI / 4));
  return (eighths + 8) % 8;
}

/**
 * Shows a pie menu around the pointer. An item is chosen by clicking it, or by clicking anywhere in
 * its direction. Holding the key that opened the menu, pointing and letting go chooses too.
 * Escape, a right click, or a click in the middle closes it.
 * @param x Where the pointer is, in window coordinates.
 * @param items Up to eight, clockwise from the top.
 * @param holdKey The `KeyboardEvent.code` of the key that opened the menu.
 */
export function showRadialMenu(
  x: number,
  y: number,
  title: string,
  items: readonly RadialItem[],
  holdKey: string,
): void {
  const within = (value: number, reach: number, size: number): number =>
    Math.max(reach, Math.min(value, size - reach));
  const center = {
    x: within(x, REACH_X, window.innerWidth),
    y: within(y, REACH_Y, window.innerHeight),
  };
  showInLayer((layer, signal) => {
    const at = (element: HTMLElement, dx: number, dy: number): HTMLElement => {
      element.style.left = `${center.x + dx}px`;
      element.style.top = `${center.y + dy}px`;
      return element;
    };
    const buttons = items.map((item, i) => {
      const button = h('button', {
        class: 'radial-item',
        text: item.label,
        attrs: { type: 'button', role: 'menuitem' },
      });
      button.disabled = item.disabled ?? false;
      return at(button, ...OFFSETS[i]!) as HTMLButtonElement;
    });
    const menu = h(
      'div',
      { class: 'radial-menu', attrs: { role: 'menu', 'aria-label': title } },
      at(h('div', { class: 'radial-hub' }), 0, 0),
      at(h('div', { class: 'radial-title', text: title }), 0, 32),
      ...buttons,
    );
    layer.appendChild(menu);

    let pointed: number | null = null;
    /** Whether the pointer was moved enough for letting go of the key to choose. */
    let hasMoved = false;
    const point = (e: MouseEvent): void => {
      const direction = directionOf(e.clientX - center.x, e.clientY - center.y);
      pointed = direction !== null && buttons[direction]?.disabled === false ? direction : null;
      buttons.forEach((button, i) => button.classList.toggle('pointed', i === pointed));
    };
    const choose = (index: number): void => {
      closeContextMenu();
      items[index]!.action();
    };

    menu.addEventListener('pointermove', (e) => {
      hasMoved ||= Math.hypot(e.clientX - x, e.clientY - y) >= DEAD_ZONE_PX;
      point(e);
    });
    menu.addEventListener('click', (e) => {
      const button = (e.target as Element).closest('button');
      if (button) return choose(buttons.indexOf(button));
      point(e);
      if (pointed !== null) choose(pointed);
      else if (directionOf(e.clientX - center.x, e.clientY - center.y) === null) {
        closeContextMenu();
      }
    });
    menu.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      closeContextMenu();
    });
    window.addEventListener(
      'keyup',
      (e) => {
        if (e.code === holdKey && hasMoved && pointed !== null) choose(pointed);
      },
      { signal },
    );
  });
}
