import { existsSync } from 'node:fs';
import { SourceMap, type SourceMapPayload } from 'node:module';
import { join, relative } from 'node:path';
import type * as Vite from 'vite';
import {
  isCodePlace,
  type CodePosition,
  type GameMessage,
  type StackFrame,
} from '../../shared/problems';
import { asRecord } from '../../shared/records';
import { placesIn } from './runtime/stack.js';

/*
 * Reads what games send for the Console panel, and tells their own consoles which lines of the files
 * messages come from, see `runtime/editor-link.js`. A game is code of the project, so it can send
 * anything.
 */

const SEVERITIES: ReadonlyMap<unknown, GameMessage['severity']> = new Map([
  ['error', 'error'],
  ['warn', 'warning'],
  ['info', 'log'],
  ['log', 'log'],
]);
const MAX_MESSAGES = 200;
const MAX_TEXT = 10_001;
/** The console of a game asks for all of its messages at once when it opens. */
const MAX_LOCATED = 1000;
const MAX_FRAMES = 20;
const MAX_NAME = 200;

/** An address with a line and column in a message, such as `/src/rotate.ts:4:9` in a stack trace. */
const ADDRESS = /(?<=^|[\s(])(\/[^\s()?:]+)(?:\?[^\s():]*)?:(\d+):(\d+)/g;

/** The runtime of Easel prints for others, so the line that called it says more. */
const RUNTIME_FOLDER = 'src/easel/';

type LocateServer = Pick<Vite.ViteDevServer, 'moduleGraph'>;

/** What the files of the project have to do with a message. */
type LocatedMessage = Pick<GameMessage, 'text' | 'position' | 'stack'>;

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
      ...(await locateMessage(server, root, text, frames)),
      source: typeof source === 'string' ? source : null,
      player,
      count: Number.isSafeInteger(count) ? Math.max(1, count as number) : 1,
      time: Number.isFinite(time) ? (time as number) : Date.now(),
    });
  }
  return result;
}

/** The places of messages, for the console of the game that asks for them. In the same order. */
export async function locateMessages(
  server: LocateServer,
  root: string,
  messages: unknown,
): Promise<LocatedMessage[]> {
  if (!Array.isArray(messages)) return [];
  const result: LocatedMessage[] = [];
  for (const message of messages.slice(0, MAX_LOCATED)) {
    const { text, frames } = asRecord(message);
    result.push(await locateMessage(server, root, typeof text === 'string' ? text : '', frames));
  }
  return result;
}

async function locateMessage(
  server: LocateServer,
  root: string,
  text: string,
  frames: unknown,
): Promise<LocatedMessage> {
  const found = await findStack(server, root, frames);
  // What a package prints comes from no script, but its text can say where something is.
  const stack = found.length > 0 ? found : namedPlaces(root, text.slice(0, MAX_TEXT));
  const [first] = stack;
  return {
    text: await nameFiles(server, root, text.slice(0, MAX_TEXT)),
    position: first ? { path: first.path, line: first.line, column: first.column } : null,
    stack,
  };
}

async function findStack(
  server: LocateServer,
  root: string,
  frames: unknown,
): Promise<StackFrame[]> {
  if (!Array.isArray(frames)) return [];
  const stack = new Map<string, StackFrame>();
  for (const frame of frames.slice(0, MAX_FRAMES) as unknown[]) {
    const { path, name } = asRecord(frame);
    if (typeof path !== 'string' || !isCodePlace(frame)) continue;
    const position = await locate(server, root, path, frame.line, frame.column);
    if (!position) continue;
    const key = `${position.path}:${position.line}:${position.column}`;
    if (stack.has(key)) continue;
    stack.set(key, { ...position, name: typeof name === 'string' ? name.slice(0, MAX_NAME) : '' });
  }
  const all = [...stack.values()];
  const own = all.filter(({ path }) => !path.startsWith(RUNTIME_FOLDER));
  return own.length > 0 ? own : all;
}

function namedPlaces(root: string, text: string): StackFrame[] {
  const isThere = ({ path }: StackFrame): boolean =>
    !path.split('/').includes('..') && existsSync(join(root, path));
  return placesIn(text).slice(0, MAX_FRAMES).filter(isThere);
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
  const entry = sourceMapOf(map).findEntry(line - 1, column - 1);
  if (!('originalLine' in entry)) return { path, line, column };
  return { path, line: entry.originalLine + 1, column: entry.originalColumn + 1 };
}

/** Reading a map is slow, and the messages of a game come from the same few files. */
const sourceMaps = new WeakMap<object, SourceMap>();

function sourceMapOf(map: object): SourceMap {
  let sourceMap = sourceMaps.get(map);
  if (!sourceMap) {
    sourceMap = new SourceMap(map as SourceMapPayload);
    sourceMaps.set(map, sourceMap);
  }
  return sourceMap;
}

function decode(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
