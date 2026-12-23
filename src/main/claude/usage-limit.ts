import { asRecord } from '../../shared/records';
import type { Message } from './claude-process';

/** The plan of the user has nothing left for now. */
export interface UsageLimit {
  /** When there is something left again, in milliseconds since 1970. Null if that is not known. */
  resetsAt: number | null;
  /** Whether it takes credits that the user has to buy. */
  needsCredits: boolean;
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
