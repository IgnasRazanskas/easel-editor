// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { acceptPackageLinks } from './package-drop';

const REPOSITORY = 'https://github.com/ada/tween';
const LINK = `https://easel.ignasr.com/packages/ada/tween/?add=${encodeURIComponent(REPOSITORY)}`;

const offer = vi.fn<(repository: string) => void>();
const notify = vi.fn<(message: string) => void>();
const below = vi.fn<(e: Event) => void>();
let target: HTMLElement;

beforeEach(() => {
  HTMLElement.prototype.showPopover = () => undefined; // jsdom has none
  vi.clearAllMocks();
  // A window for each test, so that no listeners stay.
  target = document.createElement('div');
  target.addEventListener('drop', below);
  document.body.append(target);
  acceptPackageLinks(target as unknown as Window, offer, notify);
});
afterEach(() => document.body.replaceChildren());

function send(type: string, link: string, element: Element = target, types = ['text/uri-list']) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const dataTransfer = { types, getData: () => link, dropEffect: 'none' };
  Object.assign(event, { dataTransfer, relatedTarget: null });
  element.dispatchEvent(event);
  return event;
}
const hint = () => document.querySelector('.package-drop');

it('offers the package of a link from the website', () => {
  const inside = document.createElement('div');
  target.append(inside);
  expect(send('dragover', '', inside).defaultPrevented).toBe(true);
  expect(hint()).not.toBeNull();
  send('dragleave', '', inside);
  expect(hint()).toBeNull();
  send('dragover', '', inside);
  expect(send('drop', `# a comment\r\n${LINK}`, inside).defaultPrevented).toBe(true);
  expect(offer.mock.calls).toEqual([[REPOSITORY]]);
  expect(hint()).toBeNull();
});

it('says that another link is no package', () => {
  send('drop', REPOSITORY);
  expect(offer).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalledOnce();
});

it('leaves files, drags of the editor and links in text fields alone', () => {
  expect(send('dragover', '', target, ['text/uri-list', 'Files']).defaultPrevented).toBe(false);
  expect(send('dragover', '', target, ['application/x-easel-asset']).defaultPrevented).toBe(false);

  const input = document.createElement('input');
  target.append(input);
  expect(send('dragover', '', input).defaultPrevented).toBe(false);
  expect(send('drop', REPOSITORY, input).defaultPrevented).toBe(false);
  send('drop', LINK, input);
  expect(offer).toHaveBeenCalledOnce();

  send('dragstart', '');
  expect(send('dragover', '').defaultPrevented).toBe(false);
  send('drop', LINK);
  expect(offer).toHaveBeenCalledOnce();
  send('dragend', '');
  expect(send('dragover', '').defaultPrevented).toBe(true);
  expect(hint()).not.toBeNull();
});
