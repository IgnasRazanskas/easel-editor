// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { closePopoversOnPress } from './popovers';

const LEFT = 0;
const MIDDLE = 1;
const RIGHT = 2;

document.body.innerHTML = `
  <button id="opener"><span id="arrow"></span></button>
  <button id="other"></button>
  <div id="outer"><i id="inside"></i><div id="inner"></div></div>`;
const find = (id: string): HTMLElement => document.getElementById(id)!;
const outer = find('outer');
const inner = find('inner');
let open: HTMLElement[] = [];

// jsdom cannot open native popovers.
vi.spyOn(document, 'querySelectorAll').mockImplementation(
  () => [...open] as unknown as NodeListOf<HTMLElement>,
);
for (const popover of [outer, inner]) {
  popover.hidePopover = () => void (open = open.filter((other) => other !== popover));
}
(find('opener') as HTMLButtonElement).popoverTargetElement = outer;
closePopoversOnPress();

const press = (target: HTMLElement, button: number): void => {
  target.dispatchEvent(new MouseEvent('pointerdown', { button, bubbles: true }));
};

beforeEach(() => {
  open = [outer, inner];
});

it.each([LEFT, MIDDLE, RIGHT])('closes on a press outside with button %i', (button) => {
  press(find('other'), button);
  expect(open).toEqual([]);
});

it('closes even when what is pressed stops the event', () => {
  find('other').addEventListener('pointerdown', (e) => e.stopPropagation(), { once: true });
  press(find('other'), RIGHT);
  expect(open).toEqual([]);
});

it('closes only the inner popover on a press in the outer one', () => {
  press(find('inside'), RIGHT);
  expect(open).toEqual([outer]);
});

it('leaves a left press on the opener to the click that follows', () => {
  open = [outer];
  press(find('arrow'), LEFT);
  expect(open).toEqual([outer]);
  press(find('arrow'), RIGHT);
  expect(open).toEqual([]);
});
