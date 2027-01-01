/**
 * The chats of the AI Code panel. The main process runs a program of the user, Claude Code or Codex,
 * and turns what it says into these types; the editor UI shows them. What is called Claude here is
 * from when there was no other, and is for all of them.
 */

import type { TaskList } from './claude-tasks';
import { isRecord } from './records';

/** Who the user can work with. */
export const AGENTS = ['claude', 'chatgpt'] as const;
export type AgentId = (typeof AGENTS)[number];

export const AGENT_NAMES: Readonly<Record<AgentId, string>> = {
  claude: 'Claude',
  chatgpt: 'ChatGPT',
};

/** The program of each, which the user installs. */
export const PROGRAM_NAMES: Readonly<Record<AgentId, string>> = {
  claude: 'Claude Code',
  chatgpt: 'Codex',
};

export const CLAUDE_EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ClaudeEffort = (typeof CLAUDE_EFFORTS)[number];

export const EFFORT_NAMES: Readonly<Record<ClaudeEffort, string>> = {
  minimal: 'Minimal effort',
  low: 'Low effort',
  medium: 'Medium effort',
  high: 'High effort',
  xhigh: 'Extra high effort',
  max: 'Maximum effort',
};

/** Those to choose from while it is not known which ones a model has. */
export const AGENT_EFFORTS: Readonly<Record<AgentId, readonly ClaudeEffort[]>> = {
  claude: ['low', 'medium', 'high', 'xhigh', 'max'],
  chatgpt: ['low', 'medium', 'high', 'xhigh'],
};

/**
 * What Claude does without asking: nothing that changes something, edits of files, or everything.
 * It asks for commands and the like unless everything is allowed, and its questions either way.
 */
export const CHAT_PERMISSIONS = ['ask', 'accept', 'all'] as const;
export type ChatPermission = (typeof CHAT_PERMISSIONS)[number];

/** What the user chooses for each chat. Null leaves it to the settings of the program. */
export interface ChatOptions {
  /** Stays the same: no other program has what was said. */
  agent: AgentId;
  model: string | null;
  effort: ClaudeEffort | null;
  edits: ChatPermission;
}

export const DEFAULT_CHAT_OPTIONS: Readonly<ChatOptions> = {
  agent: 'claude',
  model: null,
  effort: null,
  edits: 'ask',
};

/** The model and effort that were chosen last for Claude or ChatGPT. */
export type ModelChoice = Pick<ChatOptions, 'model' | 'effort'>;

/** What new chats of a project begin with: what the user chose last. */
export interface NewChatOptions extends Record<AgentId, ModelChoice> {
  agent: AgentId;
  edits: ChatPermission;
}

export const DEFAULT_NEW_CHAT_OPTIONS: Readonly<NewChatOptions> = {
  agent: 'claude',
  edits: 'ask',
  claude: { model: null, effort: null },
  chatgpt: { model: null, effort: null },
};

export interface ClaudeModel {
  /** What the program calls it. Null is the default model of the user. */
  value: string | null;
  name: string;
  description?: string;
  /** The efforts it can use. Left out if that is not known. */
  efforts?: ClaudeEffort[];
}

/** Until the program has said which models the user can choose. */
export const KNOWN_MODELS: Readonly<Record<AgentId, readonly ClaudeModel[]>> = {
  claude: [
    { value: null, name: 'Default model' },
    { value: 'fable', name: 'Fable' },
    { value: 'opus', name: 'Opus' },
    { value: 'sonnet', name: 'Sonnet' },
    { value: 'haiku', name: 'Haiku' },
  ],
  // Its models have no names that stay, so the program is asked.
  chatgpt: [{ value: null, name: 'Default model' }],
};

/** A tool that Claude uses, such as `Edit`, `Bash` or one of the editor's own. */
export interface ToolItem {
  id: string;
  kind: 'tool';
  name: string;
  /** What to call a tool of a package, which can be gone when the chat is shown again. */
  title?: string;
  input: Record<string, unknown>;
  state: 'running' | 'done' | 'failed' | 'stopped';
  /** What came of it, as text. Long texts are cut off. */
  output: string;
}

/** The tokens that an answer took, in all of its steps together. */
export interface TokenUsage {
  /** Read for the first time. */
  input: number;
  /** Read again from the cache, for a small part of the price. */
  cached: number;
  /** Written, with what was thought. */
  output: number;
}

/** Something in a chat, in the order it is shown. */
export type ChatItem =
  | { id: string; kind: 'user' | 'assistant' | 'thinking'; text: string }
  | { id: string; kind: 'notice'; tone: 'info' | 'error'; text: string }
  /** At the end of each answer. */
  | ({ id: string; kind: 'usage' } & TokenUsage)
  | ToolItem;

/** Claude waits until the user allows or denies this. */
export interface PermissionRequest {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  /** Why it has to ask, if the program says so. */
  reason?: string;
  /** Whether it can be allowed for the rest of the chat as well. */
  canRemember: boolean;
}

export type PermissionAnswer =
  /**
   * With `remember` the like is allowed too, and with `everything` all that the chat asks for from
   * then on. The answers are for the questions of the `AskUserQuestion` tool, by their text.
   */
  | {
      allow: true;
      remember?: boolean;
      everything?: boolean;
      answers?: Record<string, string>;
    }
  /** The message tells Claude what to do instead. */
  | { allow: false; message?: string };

/** `waiting` is while there are permission requests. */
export type ChatState = 'idle' | 'running' | 'waiting';

/**
 * A chat that waits for the usage of the plan of the user: little was left when a message was sent, or
 * nothing in the middle of one.
 */
export interface ChatPause {
  /** How much of the session is left, in percent. Zero if the plan has nothing left. */
  left: number;
  /** When there is more again, in milliseconds since 1970. Null if that is not known. */
  resetsAt: number | null;
  /** When the chat goes on by itself. Null until the user chose that. */
  resumesAt: number | null;
}

/** Sends the messages when there is more again, right away, or not at all. */
export const PAUSE_ANSWERS = ['wait', 'now', 'cancel'] as const;
export type PauseAnswer = (typeof PAUSE_ANSWERS)[number];

export interface ChatSummary {
  id: string;
  title: string;
  /** When something was last said, in milliseconds since 1970. */
  updated: number;
  options: ChatOptions;
  state: ChatState;
  /** Only while the chat is idle. */
  pause: ChatPause | null;
}

export interface Chat extends ChatSummary {
  items: ChatItem[];
  requests: PermissionRequest[];
  /** Messages waiting to start, in order. Only started messages belong to the transcript. */
  queue: { id: string; text: string }[];
}

/** How many messages the history can go back. Zero keeps no versions. */
export const HISTORY_LIMITS = [0, 5, 10, 20, 50, 100] as const;
export const DEFAULT_HISTORY_LIMIT = 10;

/** A message, with the versions of the project from before and after Claude worked on it. */
export interface HistoryEntry {
  id: string;
  /** When the first version was kept, in milliseconds since 1970. */
  time: number;
  /** Null for what the project was when the user went back, if no message has that version. */
  message: { chat: string; item: string; text: string } | null;
  /** Names of versions. They are the same for the same files. */
  before: string;
  /** Null until Claude is done, and if there is no message. */
  after: string | null;
  /** The files that differ between the two, of which only the first ones are named. */
  changed: { count: number; paths: string[] } | null;
}

/** The versions of the project that the user can go back to. */
export interface ProjectHistory {
  /** The latest first. */
  entries: HistoryEntry[];
  /** How many messages are kept. */
  limit: number;
  /** The space that all versions take, in bytes. */
  size: number;
  /** The version that the project is now. Null if that is not known. */
  current: string | null;
}

/** A version to go back to. */
export interface HistoryPoint {
  entry: string;
  side: 'before' | 'after';
}

/** Something changed in a chat, or in what can be chosen. */
export interface ChatUpdate {
  chat: ChatSummary;
  /** New items, and those that changed, which have the id of before. */
  items: ChatItem[];
  /** All that are open now. */
  requests: PermissionRequest[];
  /** The full queue when it changes, including when the last message starts. */
  queue?: Chat['queue'];
  models?: Partial<Record<AgentId, ClaudeModel[]>>;
  history?: ProjectHistory;
}

/** What the user writes, with what Claude should know about the editor at that moment. */
export interface ChatMessage {
  text: string;
  /** What Easel adds to it for Claude. The chat does not show it. */
  note?: string;
  /** The open scene and the selection. */
  editor: string;
  /** What is in the project. It is only passed on when it changed. */
  project: string;
}

export interface AgentState {
  /** Where the program is. Null if it was not found. */
  program: string | null;
  models: ClaudeModel[];
}

export interface ClaudeState {
  agents: Record<AgentId, AgentState>;
  /** The folder of the project, to shorten the paths of files. */
  folder: string;
  /** The chats of the project, the latest first. */
  chats: ChatSummary[];
  tasks: TaskList;
}

/** A tool that the editor UI has to run for Claude. */
export interface ClaudeToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

/** What a tool of the editor answers to Claude. */
export interface ToolResult {
  text: string;
  isError?: boolean;
}

/** The questions of the `AskUserQuestion` tool. */
export interface ClaudeQuestion {
  question: string;
  header: string;
  multiSelect: boolean;
  options: { label: string; description: string }[];
}

/** Reads the questions from the input of the tool. Empty if there are none that can be shown. */
export function readQuestions(input: Record<string, unknown>): ClaudeQuestion[] {
  const { questions } = input;
  if (!Array.isArray(questions)) return [];
  return questions.flatMap((entry: unknown) => {
    if (!isRecord(entry) || typeof entry.question !== 'string') return [];
    const options = Array.isArray(entry.options) ? entry.options : [];
    return {
      question: entry.question,
      header: typeof entry.header === 'string' ? entry.header : '',
      multiSelect: entry.multiSelect === true,
      options: options.flatMap((option: unknown) =>
        isRecord(option) && typeof option.label === 'string'
          ? {
              label: option.label,
              description: typeof option.description === 'string' ? option.description : '',
            }
          : [],
      ),
    };
  });
}

export function isChatMessage(value: unknown): value is ChatMessage {
  if (!isRecord(value)) return false;
  const { text, editor, project } = value;
  return [text, editor, project].every((part) => typeof part === 'string') && text !== '';
}

export function isHistoryPoint(value: unknown): value is HistoryPoint {
  if (!isRecord(value) || typeof value.entry !== 'string') return false;
  return value.side === 'before' || value.side === 'after';
}

export function isHistoryLimit(value: unknown): value is number {
  return (HISTORY_LIMITS as readonly unknown[]).includes(value);
}

export function isPermissionAnswer(value: unknown): value is PermissionAnswer {
  if (!isRecord(value)) return false;
  const { allow, remember, everything, answers = {}, message } = value;
  const areFlags = [remember, everything].every((f) => f === undefined || typeof f === 'boolean');
  const isText = message === undefined || typeof message === 'string';
  const hasTexts = isRecord(answers) && Object.values(answers).every((a) => typeof a === 'string');
  return typeof allow === 'boolean' && areFlags && isText && hasTexts;
}

export function isPauseAnswer(value: unknown): value is PauseAnswer {
  return (PAUSE_ANSWERS as readonly unknown[]).includes(value);
}

export function isAgent(value: unknown): value is AgentId {
  return (AGENTS as readonly unknown[]).includes(value);
}

export function isEffort(value: unknown): value is ClaudeEffort {
  return (CLAUDE_EFFORTS as readonly unknown[]).includes(value);
}

/** A model becomes an argument of a program, so it cannot be just any text. */
export function isModelName(value: unknown): value is string {
  return typeof value === 'string' && /^[\w.:/@[\]-]{1,200}$/.test(value) && !value.startsWith('-');
}

export function isChatPermission(value: unknown): value is ChatPermission {
  return (CHAT_PERMISSIONS as readonly unknown[]).includes(value);
}

/** Reads options that were saved or sent. What is not valid gets its default. */
export function readChatOptions(value: unknown): ChatOptions {
  const { agent, model, effort, edits } = isRecord(value) ? value : {};
  return {
    agent: isAgent(agent) ? agent : 'claude', // chats from before there was a choice
    model: isModelName(model) ? model : null,
    effort: isEffort(effort) ? effort : null,
    edits: isChatPermission(edits) ? edits : 'ask',
  };
}

/** The same for what new chats begin with. */
export function readNewChatOptions(value: unknown): NewChatOptions {
  const saved = isRecord(value) ? value : {};
  const { agent, edits } = readChatOptions(saved);
  const read = (choice: unknown): ModelChoice => {
    const { model, effort } = readChatOptions(choice);
    return { model, effort };
  };
  return { agent, edits, claude: read(saved.claude), chatgpt: read(saved.chatgpt) };
}
