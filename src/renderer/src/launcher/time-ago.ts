const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 30.44 * DAY;
const YEAR = 365.25 * DAY;

/** Roughly how long ago something was, e.g. `5 days ago` or `~2 months ago`. */
export function timeAgo(time: number, now = Date.now()): string {
  const elapsed = now - time;
  if (elapsed < MINUTE) return 'just now';
  if (elapsed < HOUR) return `${count(elapsed / MINUTE, 'minute')} ago`;
  if (elapsed < DAY) return `${count(elapsed / HOUR, 'hour')} ago`;
  if (elapsed < 30 * DAY) return `${count(elapsed / DAY, 'day')} ago`;
  // Months and years are not all equally long, so these are estimates.
  const months = Math.max(1, Math.round(elapsed / MONTH));
  if (months < 12) return `~${count(months, 'month')} ago`;
  return `~${count(Math.max(1, Math.round(elapsed / YEAR)), 'year')} ago`;
}

function count(amount: number, unit: string): string {
  const whole = Math.floor(amount);
  return `${whole} ${unit}${whole === 1 ? '' : 's'}`;
}
