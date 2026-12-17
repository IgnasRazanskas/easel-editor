import { h } from './dom';

/** How much longer than the requested time a notification stays on screen. */
const LIFETIME_FACTOR = 1.5;

/**
 * Shows a short message in the bottom-right corner. It stays for 1.5 times
 * `timeoutMs`. While the pointer is over it the countdown is paused, and when
 * the pointer leaves it starts again from the full time, so it can be read.
 */
export function showNotification(message: string, timeoutMs = 6000): void {
  let host = document.querySelector<HTMLElement>('.notifications');
  if (!host) {
    host = h('div', { class: 'notifications', attrs: { role: 'status', 'aria-live': 'polite' } });
    document.body.appendChild(host);
  }
  const note = h('div', { class: 'notification', text: message });
  const lifetimeMs = timeoutMs * LIFETIME_FACTOR;
  let timerId: number | undefined;
  const pause = (): void => window.clearTimeout(timerId);
  const start = (): void => {
    timerId = window.setTimeout(() => note.remove(), lifetimeMs);
  };
  note.addEventListener('click', () => {
    pause();
    note.remove();
  });
  note.addEventListener('pointerenter', pause);
  note.addEventListener('pointerleave', () => {
    pause();
    start();
  });
  host.appendChild(note);
  start();
}
