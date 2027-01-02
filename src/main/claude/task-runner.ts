import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  AGENT_NAMES,
  isAgent,
  isChatPermission,
  isEffort,
  isModelName,
  type AgentId,
  type ChatMessage,
  type ChatOptions,
  type ChatPermission,
} from '../../shared/claude';
import {
  isTaskPlanned,
  type ClaudeTask,
  type TaskChange,
  type TaskGroup,
  type TaskList,
} from '../../shared/claude-tasks';
import { isRecord } from '../../shared/records';
import { readJson, writeJson } from '../projects/json-file';
import type { TurnResult } from './chat';
import { createPrivateFolder, privateFolder } from './private-folder';
import { UsageLimitError, type PlanRequest } from './task-planner';
import { resumeTime, type UsageLimit } from './usage-limit';

type EditorDescription = Omit<ChatMessage, 'text' | 'note'>;

/** What the list needs from the chats and the editor. */
export interface TaskHost {
  /** What is open and what is in the project. @param save Whether to save what is open first. */
  describe(save: boolean): Promise<EditorDescription>;
  /** Sorts tasks into new groups. Rejects with a `UsageLimitError` if nothing is left. */
  plan(request: Omit<PlanRequest, 'models'>, signal: AbortSignal): Promise<TaskGroup[]>;
  /** Sends a message in a chat, or in a new one with this title if it is null. Returns its id. */
  sendTask(chat: string | null, title: string, message: ChatMessage, options: ChatOptions): string;
  hasChat(chat: string): boolean;
  isBusy(chat: string): boolean;
  stop(chat: string): void;
  /** Changes what a chat is allowed to do without asking, also in the middle of a task. */
  setPermission(chat: string, edits: ChatPermission): void;
  tasksChanged(list: TaskList): void;
  /** The list has nothing more to do, or cannot go on. Not when the user stopped it. */
  tasksEnded(): void;
}

const VERSION = 1;
const FOLDER = 'tasks';
/** How much of a result is kept, which is also what later groups are told. */
const MAX_RESULT = 1200;
/** A long timer stands still while the computer sleeps, so the time is looked at again and again. */
const RESET_CHECK_MS = 20_000;
/** When this many tasks fail in a row without a word of the AI, the others would as well. */
const MAX_FAILURES = 2;

const NOT_DONE = 'NOT DONE:';
const RULES = [
  'This is a task from the task list of the user, who may be away. Do all of it, and nothing of the other tasks: they follow by themselves.',
  'Do not ask questions that you can decide yourself. Make a reasonable choice, and say which.',
  'Do not read again what you know already from this chat.',
  'End with a short summary for whoever builds on it: what there is now, and in which files, scenes and prefabs.',
  `If you could not finish it, make the last line "${NOT_DONE}" with the reason.`,
].join(' ');

interface Saved {
  tasks: ClaudeTask[];
  groups: TaskGroup[];
  agent: AgentId;
  edits: ChatPermission;
}

/**
 * The task list of a project, in `.easel/tasks/`. Each group of tasks is done in a chat of its own,
 * one after the other, so that the AI reads what they share only once.
 */
export class TaskRunner {
  private readonly file: string;
  private readonly saved: Saved;
  private isStarted = false;
  /** The task that is worked on. */
  private current: { task: ClaudeTask; group: TaskGroup; chat: string } | null = null;
  /** Who planned or worked last. */
  private worker: AgentId;
  /** The group that was worked on last. It goes first, while the program has its chat at hand. */
  private last: TaskGroup | null = null;
  private planning: AbortController | null = null;
  private isAdvancing = false;
  private resumesAt: number | null = null;
  private resetTimer: NodeJS.Timeout | undefined;
  private problem: string | null = null;
  private failures = 0;
  private isDisposed = false;

  constructor(
    private readonly root: string,
    private readonly host: TaskHost,
  ) {
    this.file = join(privateFolder(root, FOLDER), 'tasks.json');
    this.saved = readSaved(this.file);
    this.worker = this.saved.agent;
  }

  /** Whoever has only the program of another AI does not have to choose it. */
  useInstalled(agents: readonly AgentId[]): void {
    const { agent } = this.saved;
    this.saved.agent = agents.includes(agent) ? agent : (agents[0] ?? agent);
  }

  read(): TaskList {
    const { isStarted, resumesAt, problem, worker } = this;
    const state = this.planning
      ? 'planning'
      : resumesAt !== null
        ? 'limited'
        : isStarted || this.current
          ? 'running'
          : 'idle';
    return structuredClone({ ...this.saved, state, worker, isStarted, resumesAt, problem });
  }

  /** Whether files are being changed, or will be in a moment. */
  get isWorking(): boolean {
    return this.current !== null || (this.isStarted && this.resumesAt === null);
  }

  change(change: TaskChange): TaskList {
    if (this.isDisposed) throw new Error('The project is no longer open');
    switch (change.kind) {
      case 'add':
        for (const text of change.texts) {
          const about = { state: 'waiting', isBegun: false, result: '' } as const;
          this.saved.tasks.push({ id: randomUUID(), text: text.trim(), ...about });
        }
        break;
      case 'remove':
        if (this.current?.task.id === change.task) {
          const name = AGENT_NAMES[this.current.group.agent];
          throw new Error(`${name} is working on this task. Stop the list first.`);
        }
        this.drop(({ id }) => id === change.task);
        break;
      case 'clear-done':
        this.drop(({ state }) => state === 'done');
        break;
      case 'configure': {
        const group = this.saved.groups.find(({ id }) => id === change.group);
        if (!group) throw new Error('This group does not exist anymore.');
        if (group.chat !== null && group.agent !== change.agent) {
          const name = AGENT_NAMES[group.agent];
          throw new Error(`${name} has begun this group, and has to go on with it.`);
        }
        const { agent, model, effort } = change;
        Object.assign(group, { agent, model, effort });
        break;
      }
      case 'agent':
        this.saved.agent = change.agent;
        break;
      case 'edits':
        this.allow(change.edits);
        break;
      case 'plan':
        this.planOnly();
        break;
      case 'start':
        this.start();
        break;
      case 'stop':
        this.stop();
    }
    this.changed();
    return this.read();
  }

  /**
   * Call when a message in any chat is done, or was stopped.
   * @returns Whether it was a task of the list.
   */
  chatFinished(chat: string, result: TurnResult, reply: string): boolean {
    const { current } = this;
    if (this.isDisposed) return false;
    if (current?.chat !== chat) {
      // The list may wait for a chat in which the user wrote something.
      void this.advance();
      return false;
    }
    this.current = null;
    this.finishTask(current.task, result, reply);
    this.changed();
    void this.advance();
    return true;
  }

  /** Call when a chat that the list may wait for does not have to go on anymore. */
  chatFreed(): void {
    void this.advance();
  }

  /** Call when a chat was deleted. What was not done in it starts over in a new one. */
  chatRemoved(chat: string): void {
    if (this.current?.chat === chat) {
      this.current.task.state = 'waiting';
      this.current = null;
      this.isStarted = false;
    }
    for (const group of this.saved.groups.filter((group) => group.chat === chat)) {
      group.chat = null;
      for (const task of this.tasksOf(group)) if (task.state !== 'done') task.isBegun = false;
    }
    this.changed();
  }

  /** Stops, and saves the list. */
  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.isStarted = false;
    this.planning?.abort();
    this.forgetLimit();
    if (this.current) this.current.task.state = 'waiting';
    this.save();
  }

  /** Changes what all tasks are allowed to do, also the one that waits for the user now. */
  private allow(edits: ChatPermission): void {
    const wasEverything = this.saved.edits === 'all';
    this.saved.edits = edits;
    if (edits === 'all') {
      if (this.current) this.host.setPermission(this.current.chat, edits);
    } else if (wasEverything) {
      // Chats keep that everything is allowed in them, so it has to be taken back in each.
      for (const { chat } of this.saved.groups) {
        if (chat !== null && this.host.hasChat(chat)) this.host.setPermission(chat, edits);
      }
    }
  }

  // --- Working through it ------------------------------------------------------------------------

  private start(): void {
    this.forgetLimit();
    this.problem = null;
    this.failures = 0;
    for (const task of this.saved.tasks) if (task.state === 'failed') task.state = 'waiting';
    this.isStarted = this.saved.tasks.some(({ state }) => state !== 'done');
    void this.advance();
  }

  private stop(): void {
    this.isStarted = false;
    this.planning?.abort();
    this.forgetLimit();
    if (this.current) this.host.stop(this.current.chat);
  }

  private planOnly(): void {
    if (this.isStarted || this.planning) return; // it plans by itself
    this.problem = null;
    this.makePlan().then(
      () => this.advance(), // if the user started it in the meantime
      (error: unknown) => this.halt(messageOf(error)),
    );
  }

  /** Begins the next task, unless it is not time for that. */
  private async advance(): Promise<void> {
    if (this.isAdvancing || this.planning) return;
    this.isAdvancing = true;
    try {
      while (this.isStarted && !this.current && this.resumesAt === null) {
        if (!(await this.step())) break;
      }
    } catch (error) {
      if (error instanceof UsageLimitError) this.waitForReset(error.limit, error.message);
      else this.halt(messageOf(error));
    } finally {
      this.isAdvancing = false;
    }
  }

  /** @returns Whether there may be more to do right away. */
  private async step(): Promise<boolean> {
    const isGoingOn = this.last !== null && this.isReady(this.last);
    // What was added in the meantime may have to be done before the next group.
    if (!isGoingOn && this.unplanned.length > 0) {
      await this.makePlan();
      return true;
    }
    const group = isGoingOn ? this.last : this.saved.groups.find((g) => this.isReady(g));
    const task = group && this.tasksOf(group).find(({ state }) => state === 'waiting');
    if (!group || !task) {
      const count = this.saved.tasks.filter(({ state }) => state === 'waiting').length;
      const what = count === 1 ? '1 task was' : `${count} tasks were`;
      const why = `${what} not begun, because one that comes before failed.`;
      this.halt(count > 0 ? why : null);
      return false;
    }
    const about = await this.host.describe(true);
    // The user can have changed the list in the meantime.
    if (!this.isStarted || !this.saved.groups.includes(group)) return true;
    if (!group.tasks.includes(task.id)) return true;
    if (group.chat !== null && !this.host.hasChat(group.chat)) group.chat = null;
    if (group.chat !== null && this.host.isBusy(group.chat)) return false;

    const { agent, model, effort } = group;
    this.worker = agent;
    const text = task.isBegun ? `Go on with this task: ${task.text}` : task.text;
    const message = { text, note: this.noteFor(group), ...about };
    const options = { agent, model, effort, edits: this.saved.edits };
    const chat = this.host.sendTask(group.chat, group.title, message, options);
    group.chat = chat;
    task.state = 'running';
    task.isBegun = true;
    task.result = '';
    this.current = { task, group, chat };
    this.last = group;
    this.changed();
    return false;
  }

  /** What the AI is told with a task, so that it does not have to find it out. */
  private noteFor(group: TaskGroup): string {
    const tasks = this.tasksOf(group);
    if (tasks.some(({ isBegun }) => isBegun)) return RULES;
    const parts = [RULES];
    if (tasks.length > 1) {
      const others = tasks.slice(1).map(({ text }) => `- ${text}`);
      parts.push(
        `These tasks follow in this chat, so keep them in mind, but leave them for later:\n${others.join('\n')}`,
      );
    }
    const before = this.saved.groups
      .filter(({ id, chat }) => group.after.includes(id) && (chat === null || chat !== group.chat))
      .flatMap((other) => this.tasksOf(other))
      .map(({ text, result }) => `- ${text}\n  Result: ${result}`);
    if (before.length > 0) {
      parts.push(`This builds on what was done in other chats:\n${before.join('\n')}`);
    }
    return parts.join('\n\n');
  }

  private finishTask(task: ClaudeTask, result: TurnResult, reply: string): void {
    if (result.state === 'stopped') {
      task.state = 'waiting';
      this.isStarted = false;
      return;
    }
    if (result.state === 'failed') {
      if (result.limit) {
        task.state = 'waiting';
        this.waitForReset(result.limit, result.problem);
        return;
      }
      task.state = 'failed';
      task.result = result.problem.slice(0, MAX_RESULT);
      this.failures++;
      if (this.failures >= MAX_FAILURES) this.halt(result.problem);
      return;
    }
    this.failures = 0;
    const lastLine = reply.trim().split('\n').at(-1)!.replaceAll(/[*_`]/g, '').trim();
    const isDone = !lastLine.toUpperCase().startsWith(NOT_DONE);
    task.state = isDone ? 'done' : 'failed';
    const text = isDone ? reply.trim() : lastLine.slice(NOT_DONE.length).trim();
    // The summary is at the end.
    task.result = text.length > MAX_RESULT ? `…${text.slice(1 - MAX_RESULT)}` : text;
  }

  /** Goes on by itself when the plan of the user has something left again. */
  private waitForReset({ resetsAt, needsCredits }: UsageLimit, problem: string): void {
    if (!this.isStarted) return;
    if (needsCredits && resetsAt === null) return this.halt(problem);
    this.resumesAt = resumeTime(resetsAt);
    this.resetTimer = setInterval(() => {
      if (this.resumesAt === null || Date.now() < this.resumesAt) return;
      this.forgetLimit();
      this.changed();
      void this.advance();
    }, RESET_CHECK_MS);
    this.changed();
  }

  private forgetLimit(): void {
    clearInterval(this.resetTimer);
    this.resumesAt = null;
  }

  private halt(problem: string | null): void {
    const wasStarted = this.isStarted;
    this.isStarted = false;
    this.problem = problem;
    this.changed();
    if (wasStarted) this.host.tasksEnded();
  }

  // --- The plan ----------------------------------------------------------------------------------

  /** Sorts all tasks into groups that are in none, or in one that did not begin. */
  private async makePlan(): Promise<void> {
    const planning = new AbortController();
    const { agent } = this.saved;
    this.planning = planning;
    this.worker = agent;
    this.changed();
    try {
      const { project } = await this.host.describe(false);
      const begun = this.saved.groups.filter((group) => this.hasBegun(group));
      const isKept = ({ id }: ClaudeTask): boolean => begun.some((g) => g.tasks.includes(id));
      const tasks = this.saved.tasks.filter((task) => !isKept(task));
      if (planning.signal.aborted || tasks.length === 0) return;
      const known = begun.map((group) => ({ group, tasks: this.tasksOf(group) }));
      const request = { agent, tasks, begun: known, project };
      const groups = await this.host.plan(request, planning.signal);
      if (planning.signal.aborted) return;
      this.saved.groups = [...begun, ...groups];
      this.drop(() => false); // what was removed in the meantime
    } catch (error) {
      if (!planning.signal.aborted) throw error;
    } finally {
      this.planning = null;
      this.changed();
    }
  }

  private get unplanned(): ClaudeTask[] {
    return this.saved.tasks.filter(({ id }) => !isTaskPlanned(this.saved, id));
  }

  private hasBegun(group: TaskGroup): boolean {
    return this.tasksOf(group).some(({ isBegun }) => isBegun);
  }

  /** Whether the next task of a group can be done now. */
  private isReady(group: TaskGroup): boolean {
    const { groups } = this.saved;
    if (!groups.includes(group)) return false;
    const states = this.tasksOf(group).map(({ state }) => state);
    if (states.includes('failed') || !states.includes('waiting')) return false;
    // Groups that the user cleared away were done.
    const before = groups.filter(({ id }) => group.after.includes(id));
    return before.every((other) => this.tasksOf(other).every(({ state }) => state === 'done'));
  }

  private tasksOf({ tasks }: TaskGroup): ClaudeTask[] {
    return tasks.flatMap((id) => this.saved.tasks.find((task) => task.id === id) ?? []);
  }

  /** Removes tasks, and groups that have none anymore. */
  private drop(isGone: (task: ClaudeTask) => boolean): void {
    const { saved } = this;
    saved.tasks = saved.tasks.filter((task) => !isGone(task));
    const ids = new Set(saved.tasks.map(({ id }) => id));
    for (const group of saved.groups) group.tasks = group.tasks.filter((id) => ids.has(id));
    saved.groups = saved.groups.filter(({ tasks }) => tasks.length > 0);
  }

  // --- Keeping it --------------------------------------------------------------------------------

  private changed(): void {
    if (this.isDisposed) return;
    this.save();
    this.host.tasksChanged(this.read());
  }

  /** A project that cannot be written to can do without. */
  private save(): void {
    try {
      createPrivateFolder(this.root, FOLDER);
      writeJson(this.file, { version: VERSION, ...this.saved });
    } catch (error) {
      console.error('The task list could not be saved', error);
    }
  }
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

function readSaved(file: string): Saved {
  const data = readJson(file);
  const { version, tasks, groups, agent, edits } = isRecord(data) ? data : {};
  if (version !== VERSION || !Array.isArray(tasks) || !Array.isArray(groups)) {
    return { tasks: [], groups: [], agent: 'claude', edits: 'ask' };
  }
  const known = tasks.flatMap((task) => readTask(task) ?? []);
  const free = new Set(known.map(({ id }) => id));
  const sorted = groups.flatMap((group) => readGroup(group) ?? []);
  // A task that were in two groups would be done twice.
  for (const group of sorted) group.tasks = group.tasks.filter((id) => free.delete(id));
  return {
    tasks: known,
    groups: sorted.filter((group) => group.tasks.length > 0),
    agent: isAgent(agent) ? agent : 'claude', // lists from before there was a choice
    edits: isChatPermission(edits) ? edits : 'ask',
  };
}

function readTask(value: unknown): ClaudeTask | null {
  if (!isRecord(value)) return null;
  const { id, text, state, isBegun, result } = value;
  if (typeof id !== 'string' || typeof text !== 'string') return null;
  return {
    id,
    text,
    // One that was running when Easel ended goes on with the next start.
    state: state === 'done' || state === 'failed' ? state : 'waiting',
    isBegun: isBegun === true,
    result: typeof result === 'string' ? result : '',
  };
}

function readGroup(value: unknown): TaskGroup | null {
  if (!isRecord(value) || typeof value.id !== 'string') return null;
  const { id, title, reason, tasks, after, agent, model, effort, chat } = value;
  const texts = (list: unknown): string[] =>
    Array.isArray(list) ? list.filter((entry) => typeof entry === 'string') : [];
  return {
    id,
    title: typeof title === 'string' ? title : '',
    reason: typeof reason === 'string' ? reason : '',
    tasks: texts(tasks),
    after: texts(after),
    agent: isAgent(agent) ? agent : 'claude',
    model: isModelName(model) ? model : null,
    effort: isEffort(effort) ? effort : null,
    chat: typeof chat === 'string' ? chat : null,
  };
}
