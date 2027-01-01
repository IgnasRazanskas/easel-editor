/**
 * The task list of the AI Code panel. The user writes down what to make; an AI sorts it into groups
 * that share a chat, and works through them one after the other.
 */

import {
  isAgent,
  isChatPermission,
  isEffort,
  isModelName,
  type AgentId,
  type ChatPermission,
  type ClaudeEffort,
} from './claude';
import { isRecord } from './records';

/** `failed` is also for what the AI said that it could not finish. */
export type TaskState = 'waiting' | 'running' | 'done' | 'failed';

export interface ClaudeTask {
  id: string;
  text: string;
  state: TaskState;
  /** Whether the AI got it already, so that it goes on instead of starting. */
  isBegun: boolean;
  /** The end of what the AI said about it, or why it failed. Empty before. */
  result: string;
}

/** Tasks that are done in one chat, so that what they share is read only once. */
export interface TaskGroup {
  id: string;
  title: string;
  /** Why these belong together, and get this model. */
  reason: string;
  /** Ids, in the order in which they are done. */
  tasks: string[];
  /** The ids of groups that have to be done before. */
  after: string[];
  /** Who does it. Stays the same once there is a chat. */
  agent: AgentId;
  model: string | null;
  effort: ClaudeEffort | null;
  /** The chat that it is done in. Null until it begins. */
  chat: string | null;
}

/** `limited` is while it waits until the plan of the user has something left again. */
export type TaskListState = 'idle' | 'planning' | 'running' | 'limited';

export interface TaskList {
  /** In the order in which they were added. Those that are in no group are not planned yet. */
  tasks: ClaudeTask[];
  /** In the order in which they are done. */
  groups: TaskGroup[];
  /** Who makes the next plan, and does the groups in it. */
  agent: AgentId;
  /** What all of its chats are allowed to do without asking. */
  edits: ChatPermission;
  state: TaskListState;
  /** Who plans, works, or has nothing left at the moment. */
  worker: AgentId;
  /** Whether it goes on by itself, also while it plans or waits. */
  isStarted: boolean;
  /** When it goes on, in milliseconds since 1970. Only while it is limited. */
  resumesAt: number | null;
  /** Why it stopped, if that was not the user. */
  problem: string | null;
}

export const EMPTY_TASK_LIST: Readonly<TaskList> = {
  tasks: [],
  groups: [],
  agent: 'claude',
  edits: 'ask',
  state: 'idle',
  worker: 'claude',
  isStarted: false,
  resumesAt: null,
  problem: null,
};

/** What the user does with the list. */
export type TaskChange =
  | { kind: 'add'; texts: string[] }
  | { kind: 'remove'; task: string }
  | { kind: 'clear-done' }
  /** Chooses with what a group is done, from its next task on. */
  | ({ kind: 'configure'; group: string } & Pick<TaskGroup, 'agent' | 'model' | 'effort'>)
  /** Chooses who makes the next plan, and does the groups in it. */
  | { kind: 'agent'; agent: AgentId }
  | { kind: 'edits'; edits: ChatPermission }
  /** Sorts the tasks that did not begin into groups. */
  | { kind: 'plan' }
  /** Works through the list, and tries again what failed. It plans first what is not planned. */
  | { kind: 'start' }
  | { kind: 'stop' };

export const MAX_TASK_LENGTH = 10_000;

export function isTaskChange(value: unknown): value is TaskChange {
  if (!isRecord(value)) return false;
  switch (value.kind) {
    case 'add':
      return Array.isArray(value.texts) && value.texts.every(isTaskText);
    case 'remove':
      return typeof value.task === 'string';
    case 'configure':
      return (
        typeof value.group === 'string' &&
        isAgent(value.agent) &&
        (value.model === null || isModelName(value.model)) &&
        (value.effort === null || isEffort(value.effort))
      );
    case 'agent':
      return isAgent(value.agent);
    case 'edits':
      return isChatPermission(value.edits);
    case 'clear-done':
    case 'plan':
    case 'start':
    case 'stop':
      return true;
  }
  return false;
}

function isTaskText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= MAX_TASK_LENGTH;
}

export function isTaskPlanned({ groups }: Pick<TaskList, 'groups'>, task: string): boolean {
  return groups.some(({ tasks }) => tasks.includes(task));
}

const LIST_MARK = /^(?:[-*•]|\d+[.)])\s+(?:\[[ x]?\]\s+)?/i;

/**
 * Makes tasks of what the user wrote. A list with a dash, star or number before each entry becomes
 * one task for each, with the indented lines below it. Anything else is one task.
 */
export function splitTasks(text: string): string[] {
  const lines = text.trim().split(/\r?\n/);
  const isList = lines.every((line) => line === '' || /^\s/.test(line) || LIST_MARK.test(line));
  if (!isList) return [lines.join('\n')].filter(Boolean);
  const tasks: string[][] = [];
  for (const line of lines) {
    if (LIST_MARK.test(line)) tasks.push([line.replace(LIST_MARK, '')]);
    else tasks.at(-1)?.push(line);
  }
  return tasks.map((task) => task.join('\n').trim()).filter(Boolean);
}
