// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EaselBridge } from '../../../shared/ipc';
import { PhoneTest } from './phone-test';

const URLS = ['http://192.168.1.5:12345/', 'http://10.0.0.5:12345/'];

const start = vi.fn<EaselBridge['startPhoneTest']>();
const stop = vi.fn<EaselBridge['stopPhoneTest']>();
const notify = vi.fn<(message: string) => void>();
let scene: string;
let phone: HTMLButtonElement;
let code: HTMLButtonElement;

beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  start.mockReset().mockResolvedValue(URLS);
  stop.mockReset().mockResolvedValue(undefined);
  notify.mockReset();
  scene = 'first';
  const bridge = { startPhoneTest: start, stopPhoneTest: stop };
  const { element } = new PhoneTest(bridge, () => Promise.resolve({ scene, path: null }), notify);
  [phone, code] = element.querySelectorAll('button') as unknown as [
    HTMLButtonElement,
    HTMLButtonElement,
  ];
});

afterEach(() => document.body.replaceChildren());

const dialog = (): HTMLDialogElement | null => document.querySelector('.phone-dialog');
const isIdle = (): Promise<void> =>
  vi.waitFor(() => expect(phone.getAttribute('aria-busy')).toBe('false'));

it('starts the server and shows its code, again when asked, until it is stopped', async () => {
  expect(code.disabled).toBe(true);
  phone.click();
  phone.click(); // Ignored: it is starting already.
  await isIdle();
  expect(start.mock.calls).toEqual([['first', null]]);
  expect(phone.getAttribute('aria-pressed')).toBe('true');
  expect(dialog()?.querySelector('a')?.href).toBe(URLS[0]);
  expect(dialog()?.querySelector('.phone-code svg')).not.toBeNull();

  // Closing the code by mistake leaves the server on.
  dialog()!.close();
  expect(dialog()).toBeNull();
  expect(stop).not.toHaveBeenCalled();
  scene = 'second';
  code.click();
  await isIdle();
  expect(start).toHaveBeenLastCalledWith('second', null);
  expect(dialog()?.open).toBe(true);

  phone.click();
  await isIdle();
  expect(stop).toHaveBeenCalledOnce();
  expect(dialog()).toBeNull();
  expect([phone.getAttribute('aria-pressed'), code.disabled]).toEqual(['false', true]);
});

it('shows the code of another address when that is chosen', async () => {
  phone.click();
  await isIdle();
  const before = dialog()!.querySelector('.phone-code')!.innerHTML;
  const select = dialog()!.querySelector('select')!;
  select.value = URLS[1]!;
  select.dispatchEvent(new Event('change'));
  expect(dialog()!.querySelector('a')!.textContent).toBe(URLS[1]);
  expect(dialog()!.querySelector('.phone-code')!.innerHTML).not.toBe(before);

  dialog()!.close();
  code.click();
  await isIdle();
  expect(dialog()!.querySelector('a')!.textContent).toBe(URLS[1]);
});

it('says why the server could not start', async () => {
  start.mockRejectedValue(new Error('broken config'));
  phone.click();
  await isIdle();
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('broken config'));
  expect(dialog()).toBeNull();
  expect(code.disabled).toBe(true);
});
