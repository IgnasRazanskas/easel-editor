import { randomUUID } from 'node:crypto';
import {
  AGENT_NAMES,
  isEffort,
  PROGRAM_NAMES,
  type AgentId,
  type ClaudeEffort,
  type ClaudeModel,
} from '../../shared/claude';
import type { ClaudeTask, TaskGroup } from '../../shared/claude-tasks';
import { isRecord } from '../../shared/records';
import type { AgentProcess, ProcessListener } from './claude-process';
import { nextUsageLimit, type UsageLimit } from './usage-limit';

/**
 * Sorting a list takes some thought, but no reading, so a small model of Claude does. The models of
 * ChatGPT have no names that stay, so there it is the default one.
 */
export const PLANNER_MODEL = 'sonnet';
export const PLANNER_EFFORT: ClaudeEffort = 'medium';
/** For tasks that the planner forgot. The default model of the user if there is no such one. */
const DEFAULT_MODEL = 'sonnet';
const DEFAULT_EFFORT: ClaudeEffort = 'medium';
const MAX_TITLE = 80;
const MAX_REASON = 300;

/** What the planner is, instead of an agent that works on code. */
export const PLANNER_INSTRUCTIONS = `You plan work for an AI agent, which works on a game in Easel, a scene editor for PlayCanvas. The user wrote a list of tasks. Sort them into groups. You do not do the tasks, and you have no tools.

The goal is the best result with the least usage of the user's plan:

- Each group is one chat with the agent. In a chat, the agent remembers what it read, so put tasks together that need the same scripts, scenes, prefabs or pages of documentation. Everything in a chat is sent again with each step, so do not put tasks together that share nothing, and keep a group to about six tasks.
- Find out which task needs something that another one makes, also when the user did not say so. Within a group, put what is needed first. Between groups, name the group that has to be done before in "after". Only do that for a real need: when a group fails, those after it are not done.
- Put the groups in the order in which they should be done: what others build on first, then what matters most.
- Choose the cheapest model of the list and the lowest effort that do a group well the first time, by its hardest task. Doing it again costs more than a better model. Small and clear changes need a small model with low effort, ordinary features a middle one with medium effort, and only what is large, intricate or hard to find out a large one with high effort. If one task is much harder than those around it and shares little with them, give it its own group.
- Groups that were begun are listed too. If a new task builds directly on what the agent read or made there, set "continues" to the id of that group, and it goes on in the same chat. Not for something that is only in the same game: a long chat is expensive to go on with. Not for a group of another agent either, which the list says.

Answer with nothing but JSON:

{"groups":[{"id":"A","title":"Door and key","tasks":[2,1],"after":[],"continues":null,"model":"…","effort":"medium","reason":"Both change the door script; the key needs the lock."}]}

"model" is the name before the colon in the list of models, or null if that is empty. Use every task number exactly once. "after" has ids of your groups and of those that were begun. Titles have a few words, and reasons one short sentence in the language of the tasks.`;

export interface PlanRequest {
  /** Who plans, and does the new groups. */
  agent: AgentId;
  /** What is to be sorted. */
  tasks: readonly ClaudeTask[];
  /** The groups that have a chat already, with the tasks in them. */
  begun: readonly { group: TaskGroup; tasks: readonly ClaudeTask[] }[];
  /** What is in the project, in the words of the editor. */
  project: string;
  models: readonly ClaudeModel[];
}

/** The plan could not be made because nothing is left of the usage. */
export class UsageLimitError extends Error {
  constructor(
    message: string,
    readonly limit: UsageLimit,
  ) {
    super(message);
  }
}

export function planPrompt({ agent, tasks, begun, project, models }: PlanRequest): string {
  const parts = [
    `Models:\n${models.flatMap((model) => describeModel(model) ?? []).join('\n')}`,
    `The project:\n${project}`,
  ];
  if (begun.length > 0) {
    const groups = begun.map(({ group, tasks }, i) => {
      const lines = tasks.map(({ text, state }) => `- (${state}) ${indent(text)}`);
      const other = group.agent === agent ? '' : ' (of another agent)';
      return `${begunId(i)}: ${group.title}${other}\n${lines.join('\n')}`;
    });
    parts.push(`Groups that were begun:\n${groups.join('\n')}`);
  }
  parts.push(`Tasks:\n${tasks.map(({ text }, i) => `${i + 1}. ${indent(text)}`).join('\n')}`);
  return parts.join('\n\n');
}

const begunId = (index: number): string => `G${index + 1}`;
const indent = (text: string): string => text.replaceAll('\n', '\n   ');

function describeModel({ value, name, description, efforts }: ClaudeModel): string | null {
  if (value === null) return null;
  const about = [name, description, efforts && `efforts: ${efforts.join(', ') || 'none'}`];
  return `- ${value}: ${about.filter(Boolean).join('; ')}`;
}

/**
 * Reads the answer of the planner. Whatever it says, each task ends up in exactly one group, and
 * no groups wait for each other. Throws if there is no plan in it.
 */
export function readPlan(answer: string, request: PlanRequest): TaskGroup[] {
  const { agent, tasks, begun, models } = request;
  const plan = parseObject(answer);
  if (!plan || !Array.isArray(plan.groups)) {
    throw new Error(`${AGENT_NAMES[agent]} did not answer with a plan.`);
  }

  const left = new Map(tasks.map(({ id }, i) => [i + 1, id]));
  const known = new Map(begun.map(({ group }, i) => [begunId(i), group]));
  const ids = new Map([...known].map(([name, { id }]) => [name, id]));
  const found: { group: TaskGroup; after: unknown[] }[] = [];
  for (const entry of plan.groups.filter(isRecord)) {
    const own: string[] = [];
    for (const number of listOf(entry.tasks)) {
      const task = left.get(Number(number));
      if (task === undefined) continue;
      own.push(task);
      left.delete(Number(number));
    }
    if (own.length === 0) continue;
    const continued = known.get(String(entry.continues));
    const after = [...listOf(entry.after)];
    if (continued) after.push(entry.continues);
    const group: TaskGroup = {
      id: randomUUID(),
      title: shortText(entry.title, MAX_TITLE) || 'Tasks',
      reason: shortText(entry.reason, MAX_REASON),
      tasks: own,
      after: [],
      agent,
      ...chooseModel(entry.model, entry.effort, models),
      // Another program does not have what was said there.
      chat: continued?.agent === agent ? continued.chat : null,
    };
    // An id that is there already means the group that was begun.
    if (typeof entry.id === 'string' && !ids.has(entry.id)) ids.set(entry.id, group.id);
    found.push({ group, after });
  }
  for (const { group, after } of found) {
    const others = after.flatMap((name) => ids.get(String(name)) ?? []);
    group.after = [...new Set(others)].filter((id) => id !== group.id);
  }
  const groups = sortGroups(found.map(({ group }) => group));
  if (left.size > 0) {
    groups.push({
      id: randomUUID(),
      title: 'Other tasks',
      reason: 'The plan left these out.',
      tasks: [...left.values()],
      after: [],
      agent,
      ...chooseModel(DEFAULT_MODEL, DEFAULT_EFFORT, models),
      chat: null,
    });
  }
  return groups;
}

/** Puts groups behind those that they need. Where they need each other, the first one goes first. */
export function sortGroups(groups: readonly TaskGroup[]): TaskGroup[] {
  const left = [...groups];
  const sorted: TaskGroup[] = [];
  const isLeft = (id: string): boolean => left.some((group) => group.id === id);
  while (left.length > 0) {
    const ready = left.findIndex(({ after }) => !after.some(isLeft));
    const [next] = left.splice(Math.max(ready, 0), 1);
    sorted.push({ ...next!, after: next!.after.filter((id) => !isLeft(id)) });
  }
  return sorted;
}

function chooseModel(
  model: unknown,
  effort: unknown,
  models: readonly ClaudeModel[],
): Pick<TaskGroup, 'model' | 'effort'> {
  const known = models.find(({ value }) => value !== null && value === model);
  const efforts = known?.efforts;
  const canUse = isEffort(effort) && (!efforts || efforts.includes(effort));
  return { model: known?.value ?? null, effort: canUse ? effort : null };
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function parseObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function shortText(value: unknown, length: number): string {
  if (typeof value !== 'string') return '';
  const text = value.trim().replaceAll(/\s+/g, ' ');
  return text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text;
}

/**
 * Asks a program that is only started for this.
 * @returns What it answered. Rejects with a {@link UsageLimitError} if nothing is left.
 */
export function askOnce(
  agent: AgentId,
  start: (listener: ProcessListener) => AgentProcess,
  prompt: string,
  signal: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let limit: UsageLimit | null = null;
    let isOver = false;
    const end = (action: () => void): void => {
      if (isOver) return;
      isOver = true;
      signal.removeEventListener('abort', stop);
      action();
      process.close();
    };
    const fail = (problem: string): void => {
      const error = limit ? new UsageLimitError(problem, limit) : new Error(problem);
      end(() => reject(error));
    };
    const stop = (): void => {
      fail('Stopped.');
      process.kill();
    };
    const process = start({
      message: (message) => {
        limit = nextUsageLimit(limit, message);
        if (message.type !== 'result') return;
        const text = typeof message.result === 'string' ? message.result : '';
        const errors = Array.isArray(message.errors) ? message.errors.map(String).join('\n') : '';
        if (message.is_error !== true && message.subtype === 'success') end(() => resolve(text));
        else fail(errors || text || `${AGENT_NAMES[agent]} could not make a plan.`);
      },
      request: () => Promise.reject(new Error('This is not possible while planning.')),
      cancelled: () => undefined,
      ended: (errors) => fail(errors || `${PROGRAM_NAMES[agent]} stopped unexpectedly.`),
    });
    signal.addEventListener('abort', stop);
    if (signal.aborted) return stop();
    process.send({
      type: 'user',
      message: { role: 'user', content: prompt },
      parent_tool_use_id: null,
      session_id: '',
    });
  });
}
