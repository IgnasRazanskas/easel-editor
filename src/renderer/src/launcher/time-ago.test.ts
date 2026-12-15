import { expect, it } from 'vitest';
import { timeAgo } from './time-ago';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

it.each([
  [-5 * MINUTE, 'just now'], // the clock was set back
  [30_000, 'just now'],
  [MINUTE, '1 minute ago'],
  [59 * MINUTE, '59 minutes ago'],
  [HOUR, '1 hour ago'],
  [23.9 * HOUR, '23 hours ago'],
  [DAY, '1 day ago'],
  [5.5 * DAY, '5 days ago'],
  [29 * DAY, '29 days ago'],
  [30 * DAY, '~1 month ago'],
  [60 * DAY, '~2 months ago'],
  [340 * DAY, '~11 months ago'],
  [360 * DAY, '~1 year ago'],
  [800 * DAY, '~2 years ago'],
])('describes %d ms ago as "%s"', (elapsed, text) => {
  const now = Date.UTC(2026, 0, 1);
  expect(timeAgo(now - elapsed, now)).toBe(text);
});
