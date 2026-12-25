import { randomUUID } from 'node:crypto';
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readChatOptions, type ChatItem, type ChatOptions } from '../../shared/claude';
import { isRecord } from '../../shared/records';
import { readJson, writeJson } from '../projects/json-file';
import { createPrivateFolder, privateFolder } from './private-folder';

const VERSION = 1;
const FOLDER = 'chats';
const FILE = /^([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.json$/;

/** A chat as it is kept in its file. */
export interface StoredChat {
  id: string;
  title: string;
  /** Milliseconds since 1970, like `updated`. */
  created: number;
  updated: number;
  /** The conversation in the program, which has all that Claude remembers. Null before the first. */
  sessionId: string | null;
  /** Whether the user took the project back to an earlier version, which Claude was not told yet. */
  wentBack?: boolean;
  /** The instructions of packages that Claude was told last. Left out if there were none. */
  toldPackages?: string;
  options: ChatOptions;
  items: ChatItem[];
}

/** @param title Made from the first message if it is empty. */
export function newChat(options: ChatOptions, title = ''): StoredChat {
  const now = Date.now();
  const id = randomUUID();
  return { id, title, created: now, updated: now, sessionId: null, options, items: [] };
}

/** The chats of a project, in `.easel/chats/`. They are the user's own: Git leaves them out. */
export class ChatStore {
  private readonly folder: string;

  constructor(private readonly root: string) {
    this.folder = privateFolder(root, FOLDER);
  }

  /** All chats that can be read. */
  list(): StoredChat[] {
    let names: string[];
    try {
      names = readdirSync(this.folder);
    } catch {
      return []; // there are none yet
    }
    return names.flatMap((name) => {
      const id = FILE.exec(name)?.[1];
      return (id && this.read(id)) || [];
    });
  }

  /** Writes a chat. A project that cannot be written to can do without. */
  save(chat: StoredChat): void {
    try {
      createPrivateFolder(this.root, FOLDER);
      writeJson(join(this.folder, `${chat.id}.json`), { version: VERSION, ...chat });
    } catch (error) {
      console.error('A chat could not be saved', error);
    }
  }

  delete(id: string): void {
    if (FILE.test(`${id}.json`)) rmSync(join(this.folder, `${id}.json`), { force: true });
  }

  private read(id: string): StoredChat | null {
    const data = readJson(join(this.folder, `${id}.json`));
    if (!isRecord(data) || data.version !== VERSION || !Array.isArray(data.items)) return null;
    const { title, created, updated, sessionId, wentBack, toldPackages, options, items } = data;
    const time = (value: unknown): number => (typeof value === 'number' ? value : 0);
    return {
      id,
      title: typeof title === 'string' ? title : '',
      created: time(created),
      updated: time(updated),
      sessionId: typeof sessionId === 'string' && FILE.test(`${sessionId}.json`) ? sessionId : null,
      ...(wentBack === true ? { wentBack } : {}),
      ...(typeof toldPackages === 'string' ? { toldPackages } : {}),
      options: readChatOptions(options),
      items: items.flatMap((item) => readItem(item) ?? []),
    };
  }
}

function readItem(value: unknown): ChatItem | null {
  if (!isRecord(value) || typeof value.id !== 'string') return null;
  const { id, kind, text } = value;
  if (kind === 'tool') {
    const { name, title, input, state, output } = value;
    if (typeof name !== 'string' || !isRecord(input)) return null;
    const isDone = state === 'done' || state === 'failed';
    return {
      id,
      kind,
      name,
      ...(typeof title === 'string' ? { title } : {}),
      input,
      state: isDone ? state : 'stopped', // it was running when Easel ended
      output: typeof output === 'string' ? output : '',
    };
  }
  if (kind === 'usage') {
    const { input, cached, output } = value;
    const count = (tokens: unknown): number => (typeof tokens === 'number' ? tokens : 0);
    return { id, kind, input: count(input), cached: count(cached), output: count(output) };
  }
  if (typeof text !== 'string') return null;
  if (kind === 'notice') return { id, kind, tone: value.tone === 'error' ? 'error' : 'info', text };
  return kind === 'user' || kind === 'assistant' || kind === 'thinking' ? { id, kind, text } : null;
}
