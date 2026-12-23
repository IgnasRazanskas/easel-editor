import { existsSync } from 'node:fs';
import { SourceMap, type SourceMapPayload } from 'node:module';
import { join, relative } from 'node:path';
import type * as Vite from 'vite';
import type { CodePosition, GameMessage } from '../../shared/problems';
import { asRecord } from '../../shared/records';

/*
 * Reads what games send for the Console panel, see `runtime/editor-link.js`. A game is code of the
 * project, so it can send anything.
 */

const SEVERITIES: ReadonlyMap<unknown, GameMessage['severity']> = new Map([
  ['error', 'error'],
  ['warn', 'warning'],
  ['info', 'log'],
  ['log', 'log'],
]);
const MAX_MESSAGES = 200;
const MAX_TEXT = 10_001;
const MAX_FRAMES = 10;

/** An address with a line and column in a message, such as `/src/rotate.ts:4:9` in a stack trace. */
const ADDRESS = /(?<=^|[\s(])(\/[^\s()?:]+)(?:\?[^\s():]*)?:(\d+):(\d+)/g;

/** The runtime of Easel prints for others, so the line that called it says more. */
const RUNTIME_FOLDER = 'src/easel/';

type LocateServer = Pick<Vite.ViteDevServer, 'moduleGraph'>;

/** The messages in what a game sent, with their places in the files of the project. */
export async function readMessages(
  server: LocateServer,
  root: string,
  player: number,
  data: unknown,
): Promise<GameMessage[]> {
  const { messages } = asRecord(data);
  if (!Array.isArray(messages)) return [];
  const result: GameMessage[] = [];
  for (const message of messages.slice(0, MAX_MESSAGES)) {
    const { type, text, source, count, time, frames } = asRecord(message);
    const severity = SEVERITIES.get(type);
    if (!severity || typeof text !== 'string') continue;
    result.push({
      severity,
      text: await nameFiles(server, root, text.slice(0, MAX_TEXT)),
      source: typeof source === 'string' ? source : null,
      player,
      count: Number.isSafeInteger(count) ? Math.max(1, count as number) : 1,
      time: Number.isFinite(time) ? (time as number) : Date.now(),
      position: await findPosition(server, root, frames),
    });
  }
  return result;
}

async function findPosition(
  server: LocateServer,
  root: string,
  frames: unknown,
): Promise<CodePosition | null> {
  if (!Array.isArray(frames)) return null;
  let first: CodePosition | null = null;
  for (const frame of frames.slice(0, MAX_FRAMES)) {
    const { path, line, column } = asRecord(frame);
    if (typeof path !== 'string' || !isPlace(line) || !isPlace(column)) continue;
    const position = await locate(server, root, path, line, column);
    if (position && !position.path.startsWith(RUNTIME_FOLDER)) return position;
    first ??= position;
  }
  return first;
}

/** Replaces the addresses in a stack trace by the files, with the lines they have there. */
async function nameFiles(server: LocateServer, root: string, text: string): Promise<string> {
  const parts: string[] = [];
  let end = 0;
  for (const match of text.matchAll(ADDRESS)) {
    const [whole, path, line, column] = match;
    const address = decode(path!);
    const position = await locate(server, root, address, Number(line), Number(column));
    if (!position) continue;
    parts.push(
      text.slice(end, match.index),
      `${position.path}:${position.line}:${position.column}`,
    );
    end = match.index + whole.length;
  }
  return parts.join('') + text.slice(end);
}

/**
 * The place in a file of the project that a place in what the server serves was made from. Null if
 * it is not from such a file.
 * @param address The path of its address, decoded.
 */
export async function locate(
  { moduleGraph }: LocateServer,
  root: string,
  address: string,
  line: number,
  column: number,
): Promise<CodePosition | null> {
  if (!address.startsWith('/') || address.split('/').includes('..')) return null;
  const module = await moduleGraph.getModuleByUrl(encodeURI(address)).catch(() => undefined);
  const file = module?.file ?? join(root, 'public', address);
  const path = relative(root, file).replaceAll('\\', '/');
  const isOutside = path.startsWith('../') || /^[a-z]:/i.test(path);
  if (isOutside || path.includes('node_modules/') || !existsSync(file)) return null;
  const map = module?.transformResult?.map;
  if (!map || !map.mappings) return { path, line, column };
  const entry = new SourceMap(map as unknown as SourceMapPayload).findEntry(line - 1, column - 1);
  if (!('originalLine' in entry)) return { path, line, column };
  return { path, line: entry.originalLine + 1, column: entry.originalColumn + 1 };
}

function isPlace(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function decode(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
