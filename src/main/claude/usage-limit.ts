import { asRecord } from '../../shared/records';
import type { Message } from './claude-process';

/** The plan of the user has nothing left for now. */
export interface UsageLimit {
  /** When there is something left again, in milliseconds since 1970. Null if that is not known. */
  resetsAt: number | null;
  /** Whether it takes credits that the user has to buy. */
  needsCredits: boolean;
}

/** What is left of the plan of the user. */
export interface PlanUsage {
  /** Of the session, in percent. Zero if the week has nothing left. */
  left: number;
  /** When there is more again, in milliseconds since 1970. */
  resetsAt: number;
}

/** With less than this left, in percent, the user is asked before a message is sent. */
export const LOW_USAGE = 10;

/** Added to the time of a reset, which is not exact. */
const RESET_MARGIN_MS = 60_000;
/** How long to wait for a reset if its time is not known. */
const UNKNOWN_RESET_MS = 15 * 60_000;

/** When to go on after a limit. */
export function resumeTime(resetsAt: number | null, now = Date.now()): number {
  return resetsAt !== null && resetsAt > now ? resetsAt + RESET_MARGIN_MS : now + UNKNOWN_RESET_MS;
}

/** Times below this are in seconds. As milliseconds, they would be in 1970. */
const MIN_MILLISECONDS = 1e11;

/**
 * Reads what a message of the program says about the usage limit. Null if there is something left,
 * and undefined if it says nothing about that.
 */
export function readUsageLimit(message: Message): UsageLimit | null | undefined {
  if (message.type === 'rate_limit_event') {
    const { status, resetsAt, errorCode } = asRecord(message.rate_limit_info);
    if (status !== 'rejected') return null;
    const time = typeof resetsAt === 'number' && resetsAt > 0 ? resetsAt : null;
    return {
      resetsAt: time !== null && time < MIN_MILLISECONDS ? time * 1000 : time,
      needsCredits: errorCode === 'credits_required',
    };
  }
  if (message.type === 'assistant' && message.error === 'rate_limit') {
    return { resetsAt: null, needsCredits: false };
  }
  return undefined;
}

/** What is known after a message. One that only says that there is a limit forgets no time. */
export function nextUsageLimit(known: UsageLimit | null, message: Message): UsageLimit | null {
  const said = readUsageLimit(message);
  if (said === undefined) return known;
  return said && known && said.resetsAt === null ? known : said;
}

/**
 * Reads the answer of a program to `get_usage`. Null if nothing holds the user back or it does not
 * say, such as without a plan, or with credits that are used after it.
 */
export function readPlanUsage(answer: Message, now = Date.now()): PlanUsage | null {
  const limits = asRecord(answer.rate_limits);
  const credits = asRecord(limits.extra_usage);
  const canPay = credits.spend_limit_reached !== true && credits.credits_can_pay !== 'no';
  if (credits.is_enabled === true && canPay) return null;
  const session = readWindow(limits.five_hour, now);
  const week = readWindow(limits.seven_day, now);
  if (!week || week.left > 0) return session;
  const isSessionEmpty = session !== null && session.left <= 0;
  return isSessionEmpty && session.resetsAt > week.resetsAt ? session : week;
}

/** Null for one that was not begun, or that is over. */
function readWindow(value: unknown, now: number): PlanUsage | null {
  const { utilization, resets_at: reset } = asRecord(value);
  const resetsAt = typeof reset === 'string' ? Date.parse(reset) : NaN;
  if (typeof utilization !== 'number' || !(resetsAt > now)) return null;
  return { left: Math.max(0, 100 - utilization), resetsAt };
}
