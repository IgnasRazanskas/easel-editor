import { expect, it } from 'vitest';
import { nextUsageLimit, readPlanUsage, readUsageLimit, resumeTime } from './usage-limit';

const event = (info: Record<string, unknown>) => ({
  type: 'rate_limit_event',
  rate_limit_info: info,
});

it('reads when there is something left again, in seconds or milliseconds', () => {
  const limit = { resetsAt: 1_767_000_000_000, needsCredits: false };
  expect(readUsageLimit(event({ status: 'rejected', resetsAt: 1_767_000_000 }))).toEqual(limit);
  expect(readUsageLimit(event({ status: 'rejected', resetsAt: 1_767_000_000_000 }))).toEqual(limit);
  expect(readUsageLimit(event({ status: 'rejected', errorCode: 'credits_required' }))).toEqual({
    resetsAt: null,
    needsCredits: true,
  });
  expect(readUsageLimit(event({ status: 'allowed_warning', resetsAt: 1 }))).toBeNull();
  expect(readUsageLimit({ type: 'result' })).toBeUndefined();
});

it('keeps the time when the reply only says that there is a limit', () => {
  const known = nextUsageLimit(null, event({ status: 'rejected', resetsAt: 1_767_000_000 }));
  const reply = { type: 'assistant', error: 'rate_limit' };
  expect(nextUsageLimit(known, reply)).toBe(known);
  expect(nextUsageLimit(null, reply)).toEqual({ resetsAt: null, needsCredits: false });
  expect(nextUsageLimit(known, { type: 'assistant' })).toBe(known);
  expect(nextUsageLimit(known, event({ status: 'allowed' }))).toBeNull();
});

it('reads what is left of the session, or that the week has nothing left', () => {
  const now = Date.parse('2027-01-01T12:00:00Z');
  const at = (hours: number) => new Date(now + hours * 3_600_000).toISOString();
  const read = (session: number, week: number, more = {}) =>
    readPlanUsage(
      {
        rate_limits: {
          five_hour: { utilization: session, resets_at: at(2) },
          seven_day: { utilization: week, resets_at: at(50) },
          ...more,
        },
      },
      now,
    );
  expect(read(93, 95)).toEqual({ left: 7, resetsAt: now + 2 * 3_600_000 });
  expect(read(30, 100)).toEqual({ left: 0, resetsAt: now + 50 * 3_600_000 });
  expect(read(100, 100, { seven_day: { utilization: 100, resets_at: at(1) } })).toEqual({
    left: 0,
    resetsAt: now + 2 * 3_600_000,
  });
  // Over, not begun, or paid for with credits.
  expect(read(99, 10, { five_hour: { utilization: 99, resets_at: at(-1) } })).toBeNull();
  expect(read(99, 10, { five_hour: null })).toBeNull();
  expect(read(99, 10, { extra_usage: { is_enabled: true } })).toBeNull();
  const empty = { extra_usage: { is_enabled: true, credits_can_pay: 'no' } };
  expect(read(99, 10, empty)).toMatchObject({ left: 1 });
  expect(readPlanUsage({}, now)).toBeNull();
});

it('goes on a little after the reset, or tries again if the time is not known', () => {
  expect(resumeTime(5000, 1000)).toBe(65_000);
  expect(resumeTime(null, 1000)).toBe(901_000);
});
