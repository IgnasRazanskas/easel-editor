import { h } from './dom';

/** Shows a short message in the bottom-right corner. */
export function showNotification(message: string, timeoutMs = 6000): void {
  let host = document.querySelector<HTMLElement>('.notifications');
  if (!host) {
    host = h('div', { class: 'notifications', attrs: { role: 'status', 'aria-live': 'polite' } });
    document.body.appendChild(host);
  }
  const note = h('div', { class: 'notification', text: message });
  note.addEventListener('click', () => note.remove());
  host.appendChild(note);
  window.setTimeout(() => note.remove(), timeoutMs);
}
