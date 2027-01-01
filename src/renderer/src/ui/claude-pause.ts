/** What a chat says while it waits for the usage of the plan of the user. */

import type { ChatPause } from '../../../shared/claude';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** @param name Whose plan it is. */
export function describePause({ left, resetsAt, resumesAt }: ChatPause, name: string): string {
  const what =
    left > 0
      ? `Your ${name} session has ${Math.max(1, Math.round(left))}% left.`
      : `Your ${name} plan has nothing left for now.`;
  if (resetsAt !== null) return `${what} It resets ${timeOf(resetsAt)}.`;
  const isWaiting = resumesAt !== null;
  return `${what} When it resets is not known${isWaiting ? ', so it is tried every 15 minutes' : ''}.`;
}

/** The time of a reset in words, such as `at 20:15`. */
export function timeOf(time: number | null): string {
  if (time === null) return 'later';
  const date = new Date(time);
  const isToday = date.toDateString() === new Date().toDateString();
  const day = isToday ? '' : `${date.toLocaleDateString()} `;
  return `at ${day}${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

/** Such as `4:59`, `1:04:59` or `2 d 3 h`. */
export function countdown(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  if (seconds <= 0) return 'a moment';
  if (seconds >= DAY) {
    return `${Math.floor(seconds / DAY)} d ${Math.floor((seconds % DAY) / HOUR)} h`;
  }
  const two = (n: number): string => String(n).padStart(2, '0');
  const hours = Math.floor(seconds / HOUR);
  const minutes = Math.floor((seconds % HOUR) / MINUTE);
  const rest = two(seconds % MINUTE);
  return hours > 0 ? `${hours}:${two(minutes)}:${rest}` : `${minutes}:${rest}`;
}
