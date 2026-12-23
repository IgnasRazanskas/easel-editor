import { expect, it } from 'vitest';
import { nextUsageLimit, readUsageLimit } from './usage-limit';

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
