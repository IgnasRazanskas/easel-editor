// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import {
  DEFAULT_CHAT_OPTIONS,
  DEFAULT_NEW_CHAT_OPTIONS,
  KNOWN_MODELS,
  type AgentId,
  type Chat,
  type ChatItem,
  type ChatMessage,
  type ChatOptions,
  type ChatSummary,
  type ChatUpdate,
  type ClaudeModel,
  type ClaudeState,
  type PauseAnswer,
  type PermissionAnswer,
  type PermissionRequest,
  type HistoryPoint,
  type NewChatOptions,
  type ProjectHistory,
} from '../../../shared/claude';
import {
  EMPTY_TASK_LIST,
  type ClaudeTask,
  type TaskChange,
  type TaskList,
} from '../../../shared/claude-tasks';
import type { ClaudeBridge } from '../../../shared/ipc';
import { ClaudePanel } from './claude-panel';

const chat = (changes: Partial<Chat> = {}): Chat => ({
  id: 'one',
  title: 'Make a door',
  updated: Date.now(),
  options: { ...DEFAULT_CHAT_OPTIONS },
  state: 'idle',
  items: [{ id: 'u', kind: 'user', text: 'Make a door' }],
  pause: null,
  requests: [],
  queue: [],
  ...changes,
});

const GPT_MODELS: ClaudeModel[] = [
  { value: null, name: 'Default model' },
  { value: 'gpt-big', name: 'GPT Big', efforts: ['low', 'high'] },
];

let state: ClaudeState;
let stored: Chat;
let history: ProjectHistory;
let isShown: boolean;
/** What the project remembers for new chats. */
let newChat: NewChatOptions;
/** The message that it remembers. */
let draft: string;
let update: (update: ChatUpdate) => void;
let tasks: TaskList;
let updateTasks: (list: TaskList) => void;
let panel: ClaudePanel;
const bridge = {
  read: vi.fn(() => Promise.resolve(structuredClone(state))),
  readModels: vi.fn((_agent: AgentId) => Promise.resolve([...GPT_MODELS])),
  open: vi.fn(() => Promise.resolve(structuredClone(stored))),
  send: vi.fn((id: string | null, message: ChatMessage, options: ChatOptions) => {
    const items: ChatItem[] = [{ id: 'm', kind: 'user', text: message.text }];
    return Promise.resolve(chat({ id: id ?? 'new', state: 'running', options, items }));
  }),
  configure: vi.fn(() => Promise.resolve()),
  deleteQueued: vi.fn(() => Promise.resolve()),
  answerPause: vi.fn((_id: string, _answer: PauseAnswer) => Promise.resolve()),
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
  saveNewChat: (options: NewChatOptions) => void (newChat = options),
  saveDraft: (text: string) => void (draft = text),
};

beforeEach(async () => {
  vi.clearAllMocks();
  newChat = DEFAULT_NEW_CHAT_OPTIONS;
  draft = '';
  stored = chat();
  tasks = structuredClone(EMPTY_TASK_LIST);
  const agents = {
    claude: { program: '/bin/claude', models: [...KNOWN_MODELS.claude] },
    chatgpt: { program: '/bin/codex', models: [...KNOWN_MODELS.chatgpt] },
  };
  state = { agents, folder: 'C:\\game', chats: [], tasks };
  history = { entries: [], limit: 10, size: 0, current: null };
  isShown = true;
  await openPanel();
});

async function openPanel(): Promise<void> {
  panel = new ClaudePanel(bridge, context);
  document.body.replaceChildren(panel.element);
  panel.setNewChat(newChat);
  panel.setDraft(draft);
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
  update({
    chat: summaryOf(about),
    items,
    requests,
    ...(changes.queue && { queue: changes.queue }),
  });
}
const summaryOf = ({ id, title, updated, options, state, pause }: ChatSummary): ChatSummary => ({
  id,
  title,
  updated,
  options,
  state,
  pause,
});

it('starts a chat and shows what Claude says as it arrives', async () => {
  expect(find('.claude-context').textContent).toBe('Main · Door');
  await choose('Model', 'opus');
  await choose('Effort', 'high');
  await write('Make a door');
  const options = { agent: 'claude', model: 'opus', effort: 'high', edits: 'ask' };
  const message = { text: 'Make a door', editor: 'Open scene', project: 'Scenes' };
  expect(bridge.send).toHaveBeenCalledWith(null, message, options);
  expect(find('h2').textContent).toBe('Make a door');
  expect(find('.claude-log [role=status]').textContent).toBe('Claude is working…');

  say([{ id: 'a', kind: 'assistant', text: 'I will' }]);
  say([{ id: 'a', kind: 'assistant', text: 'I will **do** it' }]);
  expect(find('.claude-messages').children).toHaveLength(2);
  expect(find('.claude-text').innerHTML).toBe('<p>I will <strong>do</strong> it</p>');

  await click('Stop');
  expect(bridge.stop).toHaveBeenCalledWith('new');
  say([], { state: 'idle' });
  expect(find('.claude-log [role=status]').textContent).toBe('');
  await write('Also a window');
  expect(bridge.send).toHaveBeenLastCalledWith('new', expect.anything(), expect.anything());
});

it('queues follow-ups with Enter or Queue and only offers deletion until they start', async () => {
  await write('Make a door');
  const input = find<HTMLTextAreaElement>('.claude-composer textarea');
  expect(buttonOf('Queue').disabled).toBe(true);
  await write('Also a window');
  expect(bridge.send).toHaveBeenLastCalledWith(
    'new',
    { text: 'Also a window', editor: 'Open scene', project: 'Scenes' },
    DEFAULT_CHAT_OPTIONS,
  );
  expect(input.value).toBe('');
  expect(draft).toBe('');
  input.value = 'Paint it';
  input.dispatchEvent(new Event('input'));
  await click('Queue');
  expect(bridge.send).toHaveBeenCalledTimes(3);

  const first = { id: 'a', text: 'Also a window' };
  const second = { id: 'b', text: 'Paint it' };
  say([], { queue: [first, second] });
  const remove = find('.claude-queue button');
  say([{ id: 'reply', kind: 'assistant', text: 'Working' }]);
  expect(find('.claude-queue button')).toBe(remove);
  expect(find('.claude-queue').textContent).toContain(first.text);
  remove.focus();
  remove.click();
  expect(bridge.deleteQueued).toHaveBeenCalledWith('new', first.id);
  expect(bridge.stop).not.toHaveBeenCalled();
  say([], { queue: [second] });
  expect(document.activeElement).toBe(input);
  expect(find('.claude-queue').textContent).not.toContain(first.text);
  say([{ kind: 'user', ...second }], { queue: [] });
  expect(find('.claude-queue').children).toHaveLength(0);
  expect(find('.claude-messages').textContent).toContain(second.text);
  await click('Stop');
  expect(bridge.stop).toHaveBeenCalledWith('new');
  say([], { state: 'idle' });
  expect(buttonOf('Send').disabled).toBe(true);
});

it('shows only the queue of the open chat, including while waiting for permission', async () => {
  stored = chat({ state: 'waiting', requests: [request()], queue: [{ id: 'a', text: 'Next' }] });
  state.chats = [summaryOf(stored)];
  await openPanel();
  await click('Make a door');
  expect(find('.claude-queue').textContent).toContain('Next');
  await write('One more');
  expect(bridge.send).toHaveBeenCalledWith('one', expect.anything(), DEFAULT_CHAT_OPTIONS);
  expect(bridge.answer).not.toHaveBeenCalled();
  await click('New Chat');
  expect(isVisible(find('.claude-queue'))).toBe(false);
  await click('Make a door');
  expect(isVisible(find('.claude-queue'))).toBe(true);
});

it('offers to wait for usage in the place of Send, with a timer', async () => {
  const resetsAt = Date.now() + 3_600_000;
  const pause = { left: 7, resetsAt, resumesAt: null };
  const queue = [{ id: 'q', text: 'Make a door' }];
  bridge.send.mockResolvedValueOnce(chat({ id: 'new', items: [], queue, pause }));
  await write('Make a door');
  expect(find('.claude-pause').textContent).toMatch(
    /^Your Claude session has 7% left. It resets at/,
  );
  expect(isVisible(find('.claude-send'))).toBe(false);
  expect(isVisible(buttonOf('Send Anyway'))).toBe(true);
  await click('Continue as Soon as Possible');
  expect(bridge.answerPause).toHaveBeenLastCalledWith('new', 'wait');

  say([], { state: 'idle', queue, pause: { ...pause, resumesAt: resetsAt + 60_000 } });
  expect(find('.claude-timer').textContent).toMatch(/^Continues in 1:0[01]:\d\d$/);
  expect(() => buttonOf('Continue as Soon')).toThrow();
  await click('Cancel');
  expect(bridge.answerPause).toHaveBeenLastCalledWith('new', 'cancel');
  expect(find<HTMLTextAreaElement>('.claude-composer textarea').value).toBe('Make a door');
  expect(draft).toBe('Make a door');
  expect(find('h2').textContent).toBe('New chat');
  expect(isVisible(find('.claude-send'))).toBe(true);
});

it('tells about a limit once when the panel cannot be seen', async () => {
  await write('Make a door');
  isShown = false;
  const pause = { left: 0, resetsAt: null, resumesAt: null };
  say([], { state: 'idle', pause });
  say([], { state: 'idle', pause });
  expect(context.notify).toHaveBeenCalledOnce();
  expect(() => buttonOf('Send Anyway')).toThrow();
});

it('shows the tokens of an answer', async () => {
  await write('Go');
  say([{ id: 'u', kind: 'usage', input: 12_345, cached: 180_000, output: 950 }]);
  const usage = find('.claude-usage');
  expect(usage.textContent).toBe('Tokens: 12.3K new · 180K cached · 950 written');
  expect(usage.title).toContain('read again');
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

it('goes back to the open chat from the other views', async () => {
  const back = () => find('.claude-back');
  const press = (options: KeyboardEventInit = {}) =>
    find('.claude-header').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, ...options }),
    );
  expect(back().hidden).toBe(true);
  await click('History');
  expect(back().textContent).toBe('New chat');
  back().click();
  await write('Make a door');
  for (const view of ['Chats', 'Tasks', 'History']) {
    await click(view);
    expect(find('h2').hidden).toBe(true);
    expect(back().textContent).toBe('Make a door');
    back().click();
    expect(back().hidden).toBe(true);
    expect(find('h2').textContent).toBe('Make a door');
  }
  await click('History');
  press();
  expect(back().hidden).toBe(true);
  // The key is still down.
  press({ repeat: true });
  expect(bridge.stop).not.toHaveBeenCalled();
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
  expect(() => buttonOf('Allow Similar')).toThrow();
  await click('Allow');
  expect(bridge.answer).toHaveBeenLastCalledWith('new', 's', { allow: true });
  say([], { state: 'waiting', requests: [request({ id: 't' })] });
  await click('Allow All in This Chat');
  const everything = { allow: true, everything: true };
  expect(bridge.answer).toHaveBeenLastCalledWith('new', 't', everything);
  say([], { options: { ...DEFAULT_CHAT_OPTIONS, edits: 'all' } });
  expect(find<HTMLSelectElement>('[aria-label="Permissions"]').value).toBe('all');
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
  await choose('Permissions', 'accept');
  const options = { agent: 'claude', model: null, effort: null, edits: 'accept' };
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
  expect(find<HTMLSelectElement>('[aria-label="Permissions"]').value).toBe('accept');
});

it('remembers the model, effort and permissions for new chats', async () => {
  await choose('Model', 'sonnet');
  await choose('Effort', 'medium');
  await choose('Permissions', 'all');
  expect(newChat).toEqual({
    agent: 'claude',
    edits: 'all',
    claude: { model: 'sonnet', effort: 'medium' },
    chatgpt: { model: null, effort: null },
  });
  await openPanel();
  await write('Go');
  const options = { agent: 'claude', model: 'sonnet', effort: 'medium', edits: 'all' };
  expect(bridge.send).toHaveBeenCalledWith(null, expect.anything(), options);
});

it('does not allow everything in new chats after Allow All in This Chat', async () => {
  await write('Go');
  say([], { options: { ...DEFAULT_CHAT_OPTIONS, edits: 'all' } });
  await choose('Model', 'sonnet');
  expect(newChat).toMatchObject({ edits: 'ask', claude: { model: 'sonnet' } });
  await click('New Chat');
  expect(find<HTMLSelectElement>('[aria-label="Permissions"]').value).toBe('ask');
});

it('keeps a message that was not sent, until it is', async () => {
  const input = () => find<HTMLTextAreaElement>('.claude-composer textarea');
  input().value = 'Make a door\nthat opens';
  input().dispatchEvent(new Event('input'));
  await openPanel();
  expect(input().value).toBe('Make a door\nthat opens');
  expect(buttonOf('Send').disabled).toBe(false);

  bridge.send.mockRejectedValueOnce(new Error('No connection'));
  await write(input().value);
  expect(draft).toBe('Make a door\nthat opens');
  await write(input().value);
  expect(draft).toBe('');
  await openPanel();
  expect(input().value).toBe('');
});

it('starts a chat with ChatGPT, which has its own models', async () => {
  newChat = { ...DEFAULT_NEW_CHAT_OPTIONS, claude: { model: 'opus', effort: 'high' } };
  await openPanel();
  const valueOf = (label: string) => find<HTMLSelectElement>(`[aria-label="${label}"]`).value;
  expect([valueOf('AI'), valueOf('Model'), valueOf('Effort')]).toEqual(['claude', 'opus', 'high']);
  expect(bridge.readModels).not.toHaveBeenCalled();
  await choose('AI', 'chatgpt');
  expect(bridge.readModels).toHaveBeenCalledExactlyOnceWith('chatgpt');
  expect([valueOf('Model'), valueOf('Effort')]).toEqual(['', '']);
  await choose('Model', 'gpt-big');
  const efforts = [...find<HTMLSelectElement>('[aria-label=Effort]').options];
  expect(efforts.map(({ value }) => value)).toEqual(['', 'low', 'high']);
  await choose('AI', 'claude');
  expect(valueOf('Model')).toBe('opus');

  await choose('AI', 'chatgpt');
  await openPanel();
  await settle();
  expect([valueOf('AI'), valueOf('Model')]).toEqual(['chatgpt', 'gpt-big']);
  await write('Make a door');
  const options = { agent: 'chatgpt', model: 'gpt-big', effort: null, edits: 'ask' } as const;
  expect(bridge.send).toHaveBeenCalledWith(null, expect.anything(), options);
  expect(find('.claude-log [role=status]').textContent).toBe('ChatGPT is working…');
  expect(find<HTMLSelectElement>('[aria-label=AI]').disabled).toBe(true);
  say([], { state: 'waiting', options, requests: [request()] });
  expect(find('.claude-request').textContent).toContain('ChatGPT asks for permission: Run');
});

it('says why the models of ChatGPT are not known, and asks again later', async () => {
  bridge.readModels.mockRejectedValueOnce(new Error('Not signed in.'));
  await choose('AI', 'chatgpt');
  expect(find('[role=alert]').textContent).toBe('Not signed in.');
  await choose('AI', 'claude');
  await choose('AI', 'chatgpt');
  expect(find('[role=alert]').textContent).toBe('');
  expect(bridge.readModels).toHaveBeenCalledTimes(2);
});

it('shows with an icon who a chat is with', async () => {
  history = doorHistory();
  history.entries[0]!.message!.chat = 'two';
  const summary = summaryOf(stored);
  const options = { ...DEFAULT_CHAT_OPTIONS, agent: 'chatgpt' } as const;
  state.chats = [summary, { ...summary, id: 'two', title: 'Red', updated: 1000, options }];
  await openPanel();
  await settle();
  const marks = (selector: string) =>
    [...panel.element.querySelectorAll(`${selector} .claude-agent`)].map((e) =>
      e.getAttribute('aria-label'),
    );
  expect(marks('.claude-start .claude-chat')).toEqual(['Claude', 'ChatGPT']);
  await click('Chats');
  expect(marks('.claude-list')).toEqual(['Claude', 'ChatGPT']);
  await click('History');
  expect(marks('.claude-timeline')).toEqual(['ChatGPT', 'Claude']);
});

it('shows the files that ChatGPT changes at once', async () => {
  await write('Go');
  const files = [
    { name: 'Write', input: { file_path: 'src/a.mjs', content: 'a' } },
    { name: 'Delete', input: { file_path: 'src/b.mjs' } },
  ];
  say([], { state: 'waiting', requests: [request({ tool: 'EditFiles', input: { files } })] });
  const card = find('.claude-request');
  expect(card.textContent).toContain('Edit 2 files');
  expect(card.querySelector('.claude-diff')!.textContent).toBe('+ a');
  expect(card.textContent).toContain('Delete src/b.mjs');
});

it('offers only the efforts of a model', async () => {
  state.agents.claude.models = [
    { value: null, name: 'Default' },
    { value: 'haiku', name: 'Haiku', efforts: [] },
  ];
  await openPanel();
  await choose('Effort', 'max');
  await choose('Model', 'haiku');
  expect(find<HTMLSelectElement>('[aria-label=Effort]').value).toBe('');
  expect(find<HTMLSelectElement>('[aria-label=Effort]').disabled).toBe(true);
});

it('explains how to get the programs, and needs only one of them', async () => {
  const { claude, chatgpt } = state.agents;
  claude.program = chatgpt.program = null;
  state.chats = [summaryOf(stored)];
  await openPanel();
  const links = () => [...panel.element.querySelectorAll('.claude-missing a')];
  expect(links().map((a) => a.textContent)).toEqual(['Install Claude Code', 'Install Codex']);
  expect(isVisible(find('.claude-composer'))).toBe(false);
  chatgpt.program = '/bin/codex';
  await click('Look Again');
  expect(isVisible(find('.claude-missing'))).toBe(false);
  expect(isVisible(find('.claude-composer'))).toBe(true);
  const agent = find<HTMLSelectElement>('[aria-label=AI]');
  expect(agent.value).toBe('chatgpt');
  expect([...agent.options].map(({ disabled }) => disabled)).toEqual([true, false]);

  // A chat needs the program that it was with.
  await click('Make a door');
  expect(links().map((a) => a.textContent)).toEqual(['Install Claude Code']);
  expect(find('.claude-user').textContent).toBe('Make a door');
  expect(isVisible(find('.claude-composer'))).toBe(false);
  claude.program = '/bin/claude';
  await click('Look Again');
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
  const options = { agent: 'claude', model: 'sonnet', effort: 'low' } as const;
  const group = { reason: 'Same script', ...options, chat: null };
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
  await choose('Permissions of tasks', 'all');
  expect(bridge.changeTasks).toHaveBeenLastCalledWith({ kind: 'edits', edits: 'all' });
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
  const change = { kind: 'configure', group: 'g2', agent: 'claude', model: 'opus', effort: 'low' };
  expect(bridge.changeTasks).toHaveBeenLastCalledWith(change);
  await choose('AI for Door', 'chatgpt');
  const other = { ...change, agent: 'chatgpt', model: null, effort: null };
  expect(bridge.changeTasks).toHaveBeenLastCalledWith(other);
  find('[aria-label="Remove Make a menu"]').click();
  expect(bridge.changeTasks).toHaveBeenLastCalledWith({ kind: 'remove', task: 'menu' });
  await click('Open Chat');
  expect(bridge.open).toHaveBeenCalledWith('one');
  expect(isVisible(find('.claude-composer'))).toBe(true);
});

it('has tasks done by ChatGPT', async () => {
  await click('Tasks');
  const list = taskList({ agent: 'chatgpt', worker: 'chatgpt' });
  list.groups[1] = { ...list.groups[1]!, agent: 'chatgpt', model: null, effort: null };
  bridge.changeTasks.mockResolvedValueOnce(list);
  await choose('AI for tasks', 'chatgpt');
  expect(bridge.changeTasks).toHaveBeenLastCalledWith({ kind: 'agent', agent: 'chatgpt' });
  expect(find<HTMLSelectElement>('[aria-label="AI for tasks"]').value).toBe('chatgpt');
  // The models of a group are those of its AI.
  expect(bridge.readModels).toHaveBeenCalledExactlyOnceWith('chatgpt');
  const models = [...find<HTMLSelectElement>('[aria-label="Model for Door"]').options];
  expect(models.map(({ value }) => value)).toEqual(['', 'gpt-big']);
  const marks = [...panel.element.querySelectorAll('.claude-group .claude-agent')];
  expect(marks.map((mark) => mark.getAttribute('aria-label'))).toEqual(['Claude', 'ChatGPT']);
  const door = { ...list.groups[1], chat: 'two' };
  updateTasks({ ...list, groups: [list.groups[0]!, door], state: 'running', isStarted: true });
  expect(find('.claude-tasks [role=status]').textContent).toContain('ChatGPT is working');
  expect(find<HTMLSelectElement>('[aria-label="AI for Door"]').disabled).toBe(true);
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
  expect(context.notify).toHaveBeenCalledExactlyOnceWith('Work on the task list has stopped.');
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
