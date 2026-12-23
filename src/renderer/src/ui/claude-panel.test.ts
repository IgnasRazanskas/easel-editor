// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import {
  DEFAULT_CHAT_OPTIONS,
  KNOWN_MODELS,
  type Chat,
  type ChatItem,
  type ChatMessage,
  type ChatOptions,
  type ChatSummary,
  type ChatUpdate,
  type ClaudeState,
  type PermissionAnswer,
  type PermissionRequest,
  type HistoryPoint,
  type ProjectHistory,
} from '../../../shared/claude';
import {
  EMPTY_TASK_LIST,
  type ClaudeTask,
  type TaskChange,
  type TaskList,
} from '../../../shared/claude-tasks';
import type { ClaudeBridge } from '../../../shared/ipc';
import { ClaudePanel, OPTIONS_KEY } from './claude-panel';

const chat = (changes: Partial<Chat> = {}): Chat => ({
  id: 'one',
  title: 'Make a door',
  updated: Date.now(),
  options: { ...DEFAULT_CHAT_OPTIONS },
  state: 'idle',
  items: [{ id: 'u', kind: 'user', text: 'Make a door' }],
  requests: [],
  ...changes,
});

let state: ClaudeState;
let stored: Chat;
let history: ProjectHistory;
let isShown: boolean;
let update: (update: ChatUpdate) => void;
let tasks: TaskList;
let updateTasks: (list: TaskList) => void;
let panel: ClaudePanel;
const bridge = {
  read: vi.fn(() => Promise.resolve(structuredClone(state))),
  open: vi.fn(() => Promise.resolve(structuredClone(stored))),
  send: vi.fn((id: string | null, message: ChatMessage, options: ChatOptions) => {
    const items: ChatItem[] = [{ id: 'm', kind: 'user', text: message.text }];
    return Promise.resolve(chat({ id: id ?? 'new', state: 'running', options, items }));
  }),
  configure: vi.fn(() => Promise.resolve()),
  stop: vi.fn(() => Promise.resolve()),
  answer: vi.fn((_id: string, _request: string, _answer: PermissionAnswer) => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve()),
  history: vi.fn(() => Promise.resolve(structuredClone(history))),
  goBack: vi.fn((_point: HistoryPoint) => Promise.resolve(structuredClone(history))),
  setHistoryLimit: vi.fn((limit: number) => Promise.resolve({ ...history, limit })),
  clearHistory: vi.fn(() => Promise.resolve({ ...history, entries: [], size: 0 })),
  onUpdate: (listener: typeof update) => {
    update = listener;
    return () => undefined;
  },
  changeTasks: vi.fn((_change: TaskChange) => Promise.resolve(structuredClone(tasks))),
  onTasks: (listener: typeof updateTasks) => {
    updateTasks = listener;
    return () => undefined;
  },
  runTools: () => () => undefined,
} satisfies ClaudeBridge;
/** Runs before the files are replaced. */
const beforeReplacing = vi.fn(() => Promise.resolve());
const context = {
  isShown: () => isShown,
  label: () => 'Main · Door',
  describe: () => Promise.resolve({ editor: 'Open scene', project: 'Scenes' }),
  openInCodeEditor: vi.fn(() => Promise.resolve()),
  replaceFiles: <T>(action: () => Promise<T>) => beforeReplacing().then(action),
  notify: vi.fn(),
};

beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  stored = chat();
  tasks = structuredClone(EMPTY_TASK_LIST);
  const models = [...KNOWN_MODELS];
  state = { program: '/bin/claude', folder: 'C:\\game', models, chats: [], tasks };
  history = { entries: [], limit: 10, size: 0, current: null };
  isShown = true;
  await openPanel();
});

async function openPanel(): Promise<void> {
  panel = new ClaudePanel(bridge, context);
  document.body.replaceChildren(panel.element);
  await panel.refresh();
}

const find = <T extends HTMLElement>(selector: string) => panel.element.querySelector<T>(selector)!;
const settle = () => new Promise((resolve) => setTimeout(resolve));
const isVisible = (element: Element) => !element.closest('[hidden]');
function buttonOf(text: string): HTMLButtonElement {
  const all = [...panel.element.querySelectorAll('button')];
  const found = all.find((b) => isVisible(b) && b.textContent?.includes(text));
  if (!found) throw new Error(`There is no ${text}`);
  return found;
}
async function click(text: string): Promise<void> {
  buttonOf(text).click();
  await settle();
}
async function write(text: string): Promise<void> {
  const input = find<HTMLTextAreaElement>('.claude-composer textarea');
  input.value = text;
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
  await settle();
}
async function choose(label: string, value: string): Promise<void> {
  const select = find<HTMLSelectElement>(`[aria-label="${label}"]`);
  select.value = value;
  select.dispatchEvent(new Event('change'));
  await settle();
}
/** Something happens in the chat that was just started. */
function say(items: ChatItem[], changes: Partial<Chat> = {}): void {
  const { requests, ...about } = chat({ id: 'new', state: 'running', ...changes });
  update({ chat: summaryOf(about), items, requests });
}
const summaryOf = ({ id, title, updated, options, state }: ChatSummary): ChatSummary => ({
  id,
  title,
  updated,
  options,
  state,
});

it('starts a chat and shows what Claude says as it arrives', async () => {
  expect(find('.claude-context').textContent).toBe('Main · Door');
  await choose('Model', 'opus');
  await choose('Effort', 'high');
  await write('Make a door');
  const options = { model: 'opus', effort: 'high', edits: 'ask' };
  const message = { text: 'Make a door', editor: 'Open scene', project: 'Scenes' };
  expect(bridge.send).toHaveBeenCalledWith(null, message, options);
  expect(find('h2').textContent).toBe('Make a door');
  expect(find('.claude-log [role=status]').textContent).toBe('Claude is working…');

  say([{ id: 'a', kind: 'assistant', text: 'I will' }]);
  say([{ id: 'a', kind: 'assistant', text: 'I will **do** it' }]);
  expect(find('.claude-messages').children).toHaveLength(2);
  expect(find('.claude-text').innerHTML).toBe('<p>I will <strong>do</strong> it</p>');

  await write('Also a window');
  expect(bridge.send).toHaveBeenCalledOnce();
  await click('Stop');
  expect(bridge.stop).toHaveBeenCalledWith('new');
  say([], { state: 'idle' });
  expect(find('.claude-log [role=status]').textContent).toBe('');
  await write('Also a window');
  expect(bridge.send).toHaveBeenLastCalledWith('new', expect.anything(), expect.anything());
});

it('stops with Escape, but only while Claude works', async () => {
  const press = () => {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    find('.claude-composer textarea').dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(press()).toBe(false);
  await write('Make a door');
  expect(press()).toBe(true);
  expect(bridge.stop).toHaveBeenCalledOnce();
});

it('gives the text back when it could not be sent', async () => {
  bridge.send.mockRejectedValueOnce(new Error("Error invoking remote method 'x': Error: No."));
  await write('Make a door');
  expect(find('[role=alert]').textContent).toBe('No.');
  expect(find<HTMLTextAreaElement>('.claude-composer textarea').value).toBe('Make a door');
});

it('shows tool calls and changes of files', async () => {
  await write('Go');
  const edit = {
    file_path: 'C:\\game\\src\\scripts\\walk.mjs',
    old_string: 'a\nspeed = 1;\nb',
    new_string: 'a\nspeed = 2;\nb',
  };
  const tool = { kind: 'tool', state: 'done', output: 'ok' } as const;
  const objects = [{ name: 'Door' }, { name: 'Frame' }];
  say([
    { ...tool, id: 't1', name: 'Edit', input: edit },
    { ...tool, id: 't2', name: 'mcp__easel__create_objects', input: { objects } },
    { ...tool, id: 't3', name: 'Bash', input: { command: 'npm test' }, state: 'failed' },
  ]);
  const tools = [...panel.element.querySelectorAll<HTMLDetailsElement>('.claude-tool')];
  expect(tools.map((t) => t.querySelector('summary')!.textContent)).toEqual([
    'Editsrc/scripts/walk.mjs',
    'Create objectsDoor, Frame',
    'Runnpm test',
  ]);
  expect(tools.map((t) => t.open)).toEqual([true, false, false]);
  const lines = [...tools[0]!.querySelectorAll('.claude-diff div')];
  expect(lines.map((l) => l.textContent)).toEqual(['  a', '- speed = 1;', '+ speed = 2;', '  b']);
  await click('Open in Code Editor');
  expect(context.openInCodeEditor).toHaveBeenCalledWith('src/scripts/walk.mjs');

  // It stays the way the user left it when more of it arrives.
  tools[0]!.querySelector('summary')!.click();
  say([{ ...tool, id: 't1', name: 'Edit', input: edit, output: 'done' }]);
  expect(find<HTMLDetailsElement>('.claude-tool').open).toBe(false);
});

const request = (changes: Partial<PermissionRequest> = {}): PermissionRequest => ({
  id: 'r',
  tool: 'Bash',
  input: { command: 'npm install' },
  canRemember: true,
  ...changes,
});

it('asks for permission', async () => {
  await write('Go');
  say([], { state: 'waiting', requests: [request()] });
  expect(find('.claude-request').textContent).toContain('Claude asks for permission: Run');
  const instead = find<HTMLInputElement>('.claude-request input');
  instead.value = 'Use what is there';
  say([], { state: 'waiting', requests: [request(), request({ id: 's', canRemember: false })] });
  expect(find<HTMLInputElement>('.claude-request input').value).toBe('Use what is there');
  await click('Deny');
  const denied = { allow: false, message: 'Use what is there' };
  expect(bridge.answer).toHaveBeenLastCalledWith('new', 'r', denied);
  say([], { state: 'waiting', requests: [request({ id: 's', canRemember: false })] });
  expect(() => buttonOf('Allow for This Chat')).toThrow();
  await click('Allow');
  expect(bridge.answer).toHaveBeenLastCalledWith('new', 's', { allow: true });
  say([]);
  expect(isVisible(find('.claude-requests'))).toBe(false);
});

it('shows the questions of Claude', async () => {
  await write('Go');
  const options = [
    { label: 'Red', description: 'Warm' },
    { label: 'Blue', description: '' },
  ];
  const questions = [
    { question: 'Which color?', header: 'Color', multiSelect: false, options },
    { question: 'Where?', header: 'Place', multiSelect: true, options },
  ];
  const asking = request({ tool: 'AskUserQuestion', input: { questions } });
  say([], { state: 'waiting', requests: [asking] });
  expect(buttonOf('Answer').disabled).toBe(true);
  const [color, place] = [...panel.element.querySelectorAll('fieldset')];
  color!.querySelectorAll('input')[1]!.click();
  for (const box of place!.querySelectorAll<HTMLElement>('[type=checkbox]')) box.click();
  await click('Answer');
  const answers = { 'Which color?': 'Blue', 'Where?': 'Red, Blue' };
  expect(bridge.answer).toHaveBeenCalledWith('new', 'r', { allow: true, answers });
});

it('tells about a question once when the panel cannot be seen', async () => {
  await write('Go');
  isShown = false;
  say([], { state: 'waiting', requests: [request()] });
  say([], { state: 'waiting', requests: [request()] });
  expect(context.notify).toHaveBeenCalledOnce();
});

it('lists, continues and deletes the chats of the project', async () => {
  const summary = summaryOf(stored);
  state.chats = [summary, { ...summary, id: 'two', title: 'Old one', updated: 1000 }];
  await openPanel();
  expect(find('.claude-start').textContent).toContain('Make a door');
  await click('Make a door');
  expect(find('.claude-user').textContent).toBe('Make a door');
  await choose('Changes of files', 'accept');
  const options = { model: null, effort: null, edits: 'accept' };
  expect(bridge.configure).toHaveBeenCalledWith('one', options);
  await write('And a window');
  expect(bridge.send).toHaveBeenCalledWith('one', expect.anything(), options);

  await click('Chats');
  const titles = () =>
    [...panel.element.querySelectorAll('.claude-list .claude-chat-title')].map(
      (e) => e.textContent,
    );
  expect(titles()).toEqual(['Make a door', 'Old one']);
  find('.claude-list [aria-label="Delete Make a door"]').click();
  expect(bridge.remove).not.toHaveBeenCalled();
  await click('Delete');
  expect(bridge.remove).toHaveBeenCalledWith('one');
  expect(titles()).toEqual(['Old one']);
  await click('New Chat');
  expect(find('h2').textContent).toBe('New chat');
  expect(find<HTMLSelectElement>('[aria-label="Changes of files"]').value).toBe('ask');
});

it('remembers the model for new chats, but not that it can edit without asking', async () => {
  await choose('Model', 'sonnet');
  await choose('Changes of files', 'accept');
  expect(JSON.parse(localStorage.getItem(OPTIONS_KEY)!)).toEqual({ model: 'sonnet', effort: null });
  await openPanel();
  await write('Go');
  const options = { model: 'sonnet', effort: null, edits: 'ask' };
  expect(bridge.send).toHaveBeenCalledWith(null, expect.anything(), options);
});

it('offers only the efforts of a model', async () => {
  state.models = [
    { value: null, name: 'Default' },
    { value: 'haiku', name: 'Haiku', efforts: [] },
  ];
  await openPanel();
  await choose('Effort', 'max');
  await choose('Model', 'haiku');
  expect(find<HTMLSelectElement>('[aria-label=Effort]').value).toBe('');
  expect(find<HTMLSelectElement>('[aria-label=Effort]').disabled).toBe(true);
});

it('explains how to get Claude Code, and looks again', async () => {
  state.program = null;
  await openPanel();
  expect(find('.claude-missing').textContent).toContain('was not found');
  expect(isVisible(find('.claude-composer'))).toBe(false);
  state.program = '/bin/claude';
  await click('Look Again');
  expect(isVisible(find('.claude-missing'))).toBe(false);
  expect(isVisible(find('.claude-composer'))).toBe(true);
});

const doorHistory = (): ProjectHistory => ({
  entries: [
    {
      id: 'e2',
      time: Date.now(),
      message: { chat: 'one', item: 'u2', text: 'Make it red' },
      before: 'v2',
      after: null,
      changed: null,
    },
    {
      id: 'e1',
      time: Date.now(),
      message: { chat: 'one', item: 'u', text: 'Make a door' },
      before: 'v1',
      after: 'v2',
      changed: { count: 1, paths: ['src/scripts/door.mjs'] },
    },
  ],
  limit: 10,
  size: 2048,
  current: 'v2',
});

it('goes back to before a message, after asking', async () => {
  history = doorHistory();
  state.chats = [summaryOf(stored)];
  await openPanel();
  await settle();
  await click('Make a door');
  expect(find('.claude-mark').textContent).toBe('BeforeAfter1 file changed');
  // The project is like that already.
  expect(buttonOf('After').disabled).toBe(true);
  await click('Before');
  expect(find('.claude-ask').textContent).toContain('how it was before this message?');
  await click('Cancel');
  expect(document.activeElement).toBe(buttonOf('Before'));
  expect(bridge.goBack).not.toHaveBeenCalled();

  await click('Before');
  history.current = 'v1';
  await click('Go to This Version');
  expect(beforeReplacing).toHaveBeenCalledOnce();
  expect(bridge.goBack).toHaveBeenCalledWith({ entry: 'e1', side: 'before' });
  expect(buttonOf('Before').disabled).toBe(true);
  expect(buttonOf('After').disabled).toBe(false);

  update({ chat: { ...summaryOf(stored), state: 'running' }, items: [], requests: [] });
  expect(buttonOf('After').disabled).toBe(true);
});

it('shows the history as a timeline, which can be limited and cleared', async () => {
  history = doorHistory();
  await openPanel();
  await click('History');
  const texts = () =>
    [...panel.element.querySelectorAll('.claude-timeline > li')].map(
      (row) => row.querySelector('.claude-timeline-text, span')!.textContent,
    );
  expect(texts()).toEqual(['Make it red', 'Make a door']);
  expect(find('.claude-changed').textContent).toContain('src/scripts/door.mjs');
  await choose('Messages to keep', '20');
  expect(bridge.setHistoryLimit).toHaveBeenCalledWith(20);
  update({
    chat: summaryOf(stored),
    items: [],
    requests: [],
    history: { ...doorHistory(), current: 'v3' },
  });
  expect(texts()[0]).toBe('Now, with changes since the last message');

  await click('Clear History');
  expect(bridge.clearHistory).not.toHaveBeenCalled();
  await click('Delete Versions');
  expect(bridge.clearHistory).toHaveBeenCalledOnce();
  expect(find('.claude-timeline').textContent).toContain('There are no versions yet');
  await click('History');
  expect(isVisible(find('.claude-composer'))).toBe(true);
});

const taskList = (changes: Partial<TaskList> = {}): TaskList => {
  const about = { state: 'waiting', isBegun: false, result: '' } as const;
  const all: ClaudeTask[] = [
    { ...about, id: 'key', text: 'Make a key', state: 'done', isBegun: true, result: 'A prefab.' },
    { ...about, id: 'door', text: 'Make a door' },
    { ...about, id: 'menu', text: 'Make a menu' },
  ];
  const group = { reason: 'Same script', model: 'sonnet', effort: 'low', chat: null } as const;
  return {
    ...EMPTY_TASK_LIST,
    tasks: all,
    groups: [
      { ...group, id: 'g1', title: 'Key', tasks: ['key'], after: [], chat: 'one' },
      { ...group, id: 'g2', title: 'Door', tasks: ['door'], after: ['g1'] },
    ],
    ...changes,
  };
};

it('adds tasks and starts them', async () => {
  await click('Tasks');
  expect(isVisible(find('.claude-composer'))).toBe(false);
  expect(buttonOf('Plan').disabled).toBe(true);
  expect(buttonOf('Start').disabled).toBe(true);
  const input = find<HTMLTextAreaElement>('[aria-label="New task"]');
  expect(document.activeElement).toBe(input);
  input.value = '- Make a key\n- Make a door';
  tasks = taskList();
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
  await settle();
  const texts = ['Make a key', 'Make a door'];
  expect(bridge.changeTasks).toHaveBeenLastCalledWith({ kind: 'add', texts });
  expect(input.value).toBe('');
  await choose('Changes of files by tasks', 'accept');
  expect(bridge.changeTasks).toHaveBeenLastCalledWith({ kind: 'edits', edits: 'accept' });
  await click('Plan');
  expect(bridge.changeTasks).toHaveBeenLastCalledWith({ kind: 'plan' });
  await click('Start');
  expect(bridge.changeTasks).toHaveBeenLastCalledWith({ kind: 'start' });

  bridge.changeTasks.mockRejectedValueOnce(new Error('No.'));
  input.value = 'Make a menu';
  await click('Add');
  expect(input.value).toBe('Make a menu');
  expect(find('[role=alert]').textContent).toBe('No.');
});

it('shows the plan, in which the user can change the model', async () => {
  tasks = state.tasks = taskList();
  await openPanel();
  await click('Tasks');
  const titles = [...panel.element.querySelectorAll('.claude-group h3')].map((t) => t.textContent);
  expect(titles).toEqual(['1. Key', '2. Door', 'Not planned yet']);
  expect(find('.claude-tasks [role=status]').textContent).toBe('1 of 3 done');
  expect(find('[data-group=g2]').textContent).toContain('After: Key');
  expect(find('[data-group=g1] details').textContent).toContain('A prefab.');
  expect(find('[data-group=g1] select')).toBeNull();
  await choose('Model for Door', 'opus');
  const change = { kind: 'configure', group: 'g2', model: 'opus', effort: 'low' };
  expect(bridge.changeTasks).toHaveBeenLastCalledWith(change);
  find('[aria-label="Remove Make a menu"]').click();
  expect(bridge.changeTasks).toHaveBeenLastCalledWith({ kind: 'remove', task: 'menu' });
  await click('Open Chat');
  expect(bridge.open).toHaveBeenCalledWith('one');
  expect(isVisible(find('.claude-composer'))).toBe(true);
});

it('follows the task list while Claude works on it', async () => {
  history = doorHistory();
  await openPanel();
  await click('Tasks');
  updateTasks(taskList({ state: 'running', isStarted: true }));
  expect(find('.claude-tasks [role=status]').textContent).toContain('Claude is working');
  expect(() => buttonOf('Start')).toThrow();
  await click('Stop');
  expect(bridge.changeTasks).toHaveBeenLastCalledWith({ kind: 'stop' });
  await click('History');
  updateTasks(taskList({ state: 'running', isStarted: true }));
  expect(buttonOf('Before').disabled).toBe(true);
  await click('Tasks');
  updateTasks(taskList({ state: 'limited', isStarted: true, resumesAt: Date.now() }));
  expect(find('.claude-tasks [role=status]').textContent).toContain('Goes on by itself at');

  isShown = false;
  updateTasks(taskList({ problem: 'Not signed in' }));
  updateTasks(taskList({ problem: 'Not signed in' }));
  expect(context.notify).toHaveBeenCalledExactlyOnceWith(
    'Claude stopped working on the task list.',
  );
  expect(find('.claude-tasks [role=status]').textContent).toBe('Not signed in');
});

it('says why it could not go back', async () => {
  history = { ...doorHistory(), current: 'v3' };
  await openPanel();
  await click('History');
  beforeReplacing.mockRejectedValueOnce(new Error('Save the scene first.'));
  await click('Before');
  await click('Go to This Version');
  expect(find('[role=alert]').textContent).toBe('Save the scene first.');
  expect(buttonOf('Before').disabled).toBe(false);
});
