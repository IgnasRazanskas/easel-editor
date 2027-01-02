import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ChatMessage, ChatOptions, ChatPermission } from '../../shared/claude';
import type { ClaudeTask, TaskGroup, TaskList } from '../../shared/claude-tasks';
import type { TurnResult } from './chat';
import { UsageLimitError, type PlanRequest } from './task-planner';
import { TaskRunner } from './task-runner';

interface Sent {
  chat: string;
  isNew: boolean;
  title: string;
  message: ChatMessage;
  options: ChatOptions;
}

let root: string;
let runner: TaskRunner;
let sent: Sent[];
let chats: Set<string>;
let busy: Set<string>;
/** The titles of the groups for the texts of tasks, and what they come after. */
let plans: Record<string, { title: string; after?: string; chat?: string }>;

const host = {
  describe: vi.fn((_save: boolean) => Promise.resolve({ editor: 'Main', project: 'Scenes' })),
  plan: vi.fn((request: Omit<PlanRequest, 'models'>, _signal: AbortSignal) =>
    Promise.resolve(makePlan(request)),
  ),
  sendTask: (chat: string | null, title: string, message: ChatMessage, options: ChatOptions) => {
    const id = chat ?? `chat-${chats.size + 1}`;
    chats.add(id);
    sent.push({ chat: id, isNew: chat === null, title, message, options });
    return id;
  },
  hasChat: (chat: string) => chats.has(chat),
  isBusy: (chat: string) => busy.has(chat),
  stop: vi.fn((_chat: string) => undefined),
  setPermission: vi.fn((_chat: string, _edits: ChatPermission) => undefined),
  tasksChanged: vi.fn((_list: TaskList) => undefined),
  tasksEnded: vi.fn(),
};

function makePlan({ agent, tasks }: Omit<PlanRequest, 'models'>): TaskGroup[] {
  const groups = new Map<string, TaskGroup>();
  for (const { id, text } of tasks) {
    const { title, after, chat = null } = plans[text] ?? { title: text };
    const group = groups.get(title) ?? {
      id: `group ${title}`,
      title,
      reason: '',
      tasks: [],
      after: after === undefined ? [] : [`group ${after}`],
      agent,
      model: 'sonnet',
      effort: 'low' as const,
      chat,
    };
    groups.set(title, { ...group, tasks: [...group.tasks, id] });
  }
  return [...groups.values()];
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  root = mkdtempSync(join(tmpdir(), 'easel-tasks-'));
  sent = [];
  chats = new Set();
  busy = new Set();
  plans = {};
  runner = new TaskRunner(root, host);
});

afterEach(() => {
  runner.dispose();
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

const settle = () => vi.advanceTimersByTimeAsync(0);
async function change(...changes: Parameters<TaskRunner['change']>[0][]): Promise<void> {
  for (const one of changes) runner.change(one);
  await settle();
}
const add = (...texts: string[]) => change({ kind: 'add', texts });
async function finish(reply = 'Done.', result: TurnResult = { state: 'done' }): Promise<void> {
  runner.chatFinished(sent.at(-1)!.chat, result, reply);
  await settle();
}
const states = () => runner.read().tasks.map(({ text, state }) => `${text}: ${state}`);
const taskOf = (text: string): ClaudeTask => runner.read().tasks.find((t) => t.text === text)!;
const texts = () => sent.map(({ message }) => message.text);

it('does a group in one chat, and tells what follows', async () => {
  plans = { door: { title: 'House' }, key: { title: 'House' }, menu: { title: 'UI' } };
  await add('door', 'menu', 'key');
  expect(sent).toEqual([]);
  await change({ kind: 'edits', edits: 'accept' }, { kind: 'start' });
  expect(states()).toEqual(['door: running', 'menu: waiting', 'key: waiting']);
  expect(sent[0]).toMatchObject({
    isNew: true,
    title: 'House',
    message: { text: 'door', editor: 'Main', project: 'Scenes' },
    options: { model: 'sonnet', effort: 'low', edits: 'accept' },
  });
  expect(sent[0]!.message.note).toContain('leave them for later:\n- key');
  await finish();
  await finish();
  await finish();
  expect(sent.map(({ chat, message }) => `${chat} ${message.text}`)).toEqual([
    'chat-1 door',
    'chat-1 key',
    'chat-2 menu',
  ]);
  expect(sent[1]!.message.note).not.toContain('leave them for later');
  expect(host.plan).toHaveBeenCalledOnce();
  expect(runner.read()).toMatchObject({ state: 'idle', isStarted: false, problem: null });
});

it('tells once when all tasks are done, and not when the user stops the list', async () => {
  await add('door', 'menu');
  await change({ kind: 'start' });
  await change({ kind: 'stop' });
  await finish('', { state: 'stopped' });
  expect(host.tasksEnded).not.toHaveBeenCalled();
  await change({ kind: 'start' });
  await finish();
  expect(host.tasksEnded).not.toHaveBeenCalled();
  await finish();
  expect(host.tasksEnded).toHaveBeenCalledOnce();
});

it('allows everything in the chats of all tasks, until the user takes it back', async () => {
  await add('door', 'menu');
  await change({ kind: 'start' });
  await change({ kind: 'edits', edits: 'all' });
  expect(host.setPermission.mock.calls).toEqual([['chat-1', 'all']]);
  await finish();
  expect(sent[1]).toMatchObject({ chat: 'chat-2', options: { edits: 'all' } });
  runner.dispose();
  runner = new TaskRunner(root, host);
  expect(runner.read().edits).toBe('all');
  host.setPermission.mockClear();
  await change({ kind: 'edits', edits: 'accept' });
  expect(host.setPermission.mock.calls).toEqual([
    ['chat-1', 'accept'],
    ['chat-2', 'accept'],
  ]);
});

it('passes on what was made to the groups that need it', async () => {
  plans = { player: { title: 'Player' }, enemy: { title: 'Enemy', after: 'Player' } };
  await add('player', 'enemy');
  await change({ kind: 'start' });
  await finish('There is prefabs/Player.prefab.json.');
  expect(sent[1]!.message.note).toContain(
    'done in other chats:\n- player\n  Result: There is prefabs/Player.prefab.json.',
  );
});

it('leaves out what needs something that failed, and tries again on start', async () => {
  plans = {
    player: { title: 'Player' },
    enemy: { title: 'Enemy', after: 'Player' },
    menu: { title: 'UI' },
  };
  await add('player', 'enemy', 'menu');
  await change({ kind: 'start' });
  await finish('I tried.\n\n**NOT DONE: there is no model**');
  expect(taskOf('player')).toMatchObject({ state: 'failed', result: 'there is no model' });
  await finish();
  expect(states()).toEqual(['player: failed', 'enemy: waiting', 'menu: done']);
  expect(runner.read().problem).toContain('1 task was not begun');

  await change({ kind: 'start' });
  expect(sent.at(-1)).toMatchObject({ chat: 'chat-1', isNew: false });
  expect(texts().at(-1)).toBe('Go on with this task: player');
  await finish();
  expect(texts().at(-1)).toBe('enemy');
});

it('stops when Claude Code fails again and again', async () => {
  await add('a', 'b', 'c');
  await change({ kind: 'start' });
  const failed = { state: 'failed', problem: 'Not signed in', limit: null } as const;
  await finish('', failed);
  await finish('', failed);
  expect(texts()).toEqual(['a', 'b']);
  expect(runner.read()).toMatchObject({ state: 'idle', problem: 'Not signed in' });
});

it('waits for the usage limit, and goes on in the same chat', async () => {
  await add('door');
  await change({ kind: 'start' });
  const resetsAt = Date.now() + 3_600_000;
  const limit = { resetsAt, needsCredits: false };
  await finish('', { state: 'failed', problem: 'Limit reached', limit });
  expect(runner.read()).toMatchObject({ state: 'limited', resumesAt: resetsAt + 60_000 });
  expect(runner.isWorking).toBe(false);
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(sent).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(90_000);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({
    chat: 'chat-1',
    message: { text: 'Go on with this task: door' },
  });
});

it('does not wait for credits that have to be bought', async () => {
  await add('door');
  await change({ kind: 'start' });
  const limit = { resetsAt: null, needsCredits: true };
  await finish('', { state: 'failed', problem: 'Buy credits', limit });
  expect(runner.read()).toMatchObject({ state: 'idle', problem: 'Buy credits' });
  expect(states()).toEqual(['door: waiting']);
});

it('waits for the usage limit while it plans as well', async () => {
  await add('door');
  const limit = { resetsAt: null, needsCredits: false };
  host.plan.mockRejectedValueOnce(new UsageLimitError('Limit reached', limit));
  await change({ kind: 'start' });
  expect(runner.read().state).toBe('limited');
  await vi.advanceTimersByTimeAsync(16 * 60_000);
  expect(texts()).toEqual(['door']);
});

it('stops, and goes on later', async () => {
  await add('door', 'menu');
  await change({ kind: 'start' }, { kind: 'stop' });
  expect(sent).toEqual([]);
  await change({ kind: 'start' });
  await change({ kind: 'stop' });
  expect(host.stop).toHaveBeenCalledWith('chat-1');
  await finish('', { state: 'stopped' });
  expect(states()).toEqual(['door: waiting', 'menu: waiting']);
  expect(runner.read().state).toBe('idle');
  await change({ kind: 'start' });
  expect(texts()).toEqual(['door', 'Go on with this task: door']);
});

it('plans what is added meanwhile, between groups', async () => {
  plans = { door: { title: 'House' }, key: { title: 'House' }, lock: { title: 'Lock' } };
  await add('door', 'key', 'menu');
  await change({ kind: 'start' });
  await add('lock');
  await finish();
  expect(host.plan).toHaveBeenCalledOnce();
  plans.lock = { title: 'Lock', chat: 'chat-1' };
  await finish();
  expect(host.plan).toHaveBeenCalledTimes(2);
  const [{ tasks, begun }] = host.plan.mock.calls[1]!;
  expect(tasks.map(({ text }) => text)).toEqual(['menu', 'lock']);
  expect(begun.map(({ group }) => group.title)).toEqual(['House']);
  await finish();
  expect(sent.map(({ chat, message }) => `${chat} ${message.text}`)).toEqual([
    'chat-1 door',
    'chat-1 key',
    'chat-2 menu',
    'chat-1 lock',
  ]);
});

it('only plans when asked to, and keeps one planner', async () => {
  await add('door');
  await change({ kind: 'plan' }, { kind: 'plan' }, { kind: 'start' });
  expect(host.plan).toHaveBeenCalledOnce();
  expect(texts()).toEqual(['door']);

  host.plan.mockRejectedValueOnce(new Error('Overloaded'));
  await finish();
  await add('menu');
  await change({ kind: 'plan' });
  expect(runner.read()).toMatchObject({ state: 'idle', problem: 'Overloaded' });
  expect(sent).toHaveLength(1);
});

it('waits for a chat in which the user wrote something', async () => {
  plans = { door: { title: 'House' }, key: { title: 'House' } };
  await add('door', 'key');
  await change({ kind: 'start' });
  busy.add('chat-1');
  await finish();
  expect(sent).toHaveLength(1);
  busy.clear();
  await finish();
  expect(texts()).toEqual(['door', 'key']);
  expect(states()).toEqual(['door: done', 'key: running']);
});

it('starts over what was in a chat that is deleted', async () => {
  await add('door');
  await change({ kind: 'start' });
  chats.clear();
  runner.chatRemoved('chat-1');
  expect(runner.read()).toMatchObject({ state: 'idle', tasks: [{ state: 'waiting' }] });
  await change({ kind: 'start' });
  expect(sent.at(-1)).toMatchObject({ isNew: true, message: { text: 'door' } });
});

it('removes tasks, but not the one that Claude works on', async () => {
  await add('door', 'menu');
  await change({ kind: 'start' });
  expect(() => runner.change({ kind: 'remove', task: taskOf('door').id })).toThrow('Stop the list');
  await change({ kind: 'remove', task: taskOf('menu').id });
  expect(runner.read().groups.map(({ title }) => title)).toEqual(['door']);
  await finish();
  await change({ kind: 'clear-done' });
  expect(runner.read()).toMatchObject({ tasks: [], groups: [] });
});

it('has each group done by the AI that was chosen for it', async () => {
  await add('door', 'menu');
  await change({ kind: 'agent', agent: 'chatgpt' }, { kind: 'plan' });
  expect(host.plan.mock.calls[0]![0].agent).toBe('chatgpt');
  const [door, menu] = runner.read().groups;
  expect([door!.agent, menu!.agent]).toEqual(['chatgpt', 'chatgpt']);
  const claude = { agent: 'claude', model: null, effort: null } as const;
  await change({ kind: 'configure', group: menu!.id, ...claude }, { kind: 'start' });
  expect(runner.read().worker).toBe('chatgpt');
  // What was said is with the program that began.
  expect(() => runner.change({ kind: 'configure', group: door!.id, ...claude })).toThrow(
    'ChatGPT has begun this group',
  );
  await finish();
  expect(sent.map(({ options }) => options.agent)).toEqual(['chatgpt', 'claude']);
  expect(runner.read().worker).toBe('claude');

  runner.dispose();
  runner = new TaskRunner(root, host);
  expect(runner.read()).toMatchObject({
    agent: 'chatgpt',
    groups: [{ agent: 'chatgpt' }, { agent: 'claude' }],
  });
  runner.useInstalled([]);
  expect(runner.read().agent).toBe('chatgpt');
  runner.useInstalled(['claude']);
  expect(runner.read().agent).toBe('claude');
});

it('reads lists from before there was a choice as those of Claude', async () => {
  await add('door');
  await change({ kind: 'agent', agent: 'chatgpt' }, { kind: 'plan' });
  runner.dispose();
  const file = join(root, '.easel/tasks/tasks.json');
  const old = readFileSync(file, 'utf8').replaceAll(/"agent": "chatgpt",\s*/g, '');
  expect(old).not.toContain('agent');
  writeFileSync(file, old);
  runner = new TaskRunner(root, host);
  expect(runner.read()).toMatchObject({ agent: 'claude', groups: [{ agent: 'claude' }] });
});

it('keeps the list for the next time', async () => {
  await add('door', 'menu');
  await change({ kind: 'start' });
  const [group] = runner.read().groups;
  const options = { agent: 'claude', model: 'opus', effort: 'high' } as const;
  await change({ kind: 'configure', group: group!.id, ...options });
  runner.dispose();
  expect(readFileSync(join(root, '.easel/tasks/.gitignore'), 'utf8')).toBe('*\n');
  runner = new TaskRunner(root, host);
  expect(runner.read()).toMatchObject({ state: 'idle', isStarted: false });
  expect(states()).toEqual(['door: waiting', 'menu: waiting']);
  await change({ kind: 'start' });
  expect(sent.at(-1)).toMatchObject({
    chat: 'chat-1',
    message: { text: 'Go on with this task: door' },
    options: { model: 'opus', effort: 'high' },
  });
});
