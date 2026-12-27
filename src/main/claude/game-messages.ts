import type { WebContents, WebFrameMain } from 'electron';
import { isRecord } from '../../shared/records';

/** What a game printed, as the console of its Play window keeps it. */
interface GameMessage {
  type: string;
  text: string;
  /** The script it comes from, `engine`, or null if that is not known. */
  source: string | null;
  count: number;
}

/** See `play/runtime/console.js`. */
const READ_CONSOLE = `(globalThis.console?.[Symbol.for('easel.console')]?.entries ?? null)`;
/** The most messages to pass on, the latest. Errors are kept apart, so logs cannot hide them. */
const MAX_MESSAGES = 60;
const MAX_ERRORS = 40;
const MAX_TEXT = 1500;
/** How long a page can take to answer. One in an endless loop never does. */
const ANSWER_WAIT_MS = 3000;

/** What is between a game and who wants to know how it does. */
export interface PlayedGame {
  /** Reads the messages, or null if the page has no console yet. */
  read: () => Promise<unknown>;
}

export function playedGame(page: WebContents | WebFrameMain): PlayedGame {
  return {
    read: () => (page.isDestroyed() ? Promise.resolve(null) : page.executeJavaScript(READ_CONSOLE)),
  };
}

/** The messages of a game as text. Says so if there are none, or if it does not answer. */
export async function describeGame({ read }: PlayedGame): Promise<string> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), ANSWER_WAIT_MS);
  });
  const entries = await Promise.race([read().catch(() => null), late]);
  clearTimeout(timer);
  if (entries === 'late') return 'The game does not respond. A script may be in an endless loop.';
  if (!Array.isArray(entries)) return 'The page of the game did not load yet, or was closed.';
  const messages = entries.filter(isMessage);
  if (messages.length === 0) return 'The game is running and printed nothing.';

  const errors = messages.filter((m) => m.type === 'error').slice(-MAX_ERRORS);
  const others = messages.filter((m) => m.type !== 'error').slice(-MAX_MESSAGES);
  const shown = messages.filter((m) => errors.includes(m) || others.includes(m));
  const left = messages.length - shown.length;
  const count = messages.filter((m) => m.type === 'error').length;
  const summary = count === 0 ? 'No errors.' : `${count} ${count === 1 ? 'error' : 'errors'}.`;
  return [
    `${summary} Messages, the oldest first:`,
    ...(left > 0 ? [`(${left} older messages left out)`] : []),
    ...shown.map(({ type, text, source, count: times }) => {
      const from = source ? ` (${source})` : '';
      const repeated = times > 1 ? ` ×${times}` : '';
      const cut = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
      return `[${type}]${from}${repeated} ${cut}`;
    }),
  ].join('\n');
}

function isMessage(value: unknown): value is GameMessage {
  if (!isRecord(value)) return false;
  const { type, text, source, count } = value;
  return (
    typeof type === 'string' &&
    typeof text === 'string' &&
    (source === null || typeof source === 'string') &&
    typeof count === 'number'
  );
}
