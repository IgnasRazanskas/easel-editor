import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  DEFAULT_CHAT_OPTIONS,
  type Chat,
  type ChatItem,
  type ChatUpdate,
  type PermissionRequest,
} from '../../shared/claude';
import type { PackageTool } from '../../shared/package-tools';
import { claudeArguments, ClaudeService } from './claude-service';

const FAKE_CODEX = join(import.meta.dirname, 'fake-codex.mjs');
const CHATGPT = { ...DEFAULT_CHAT_OPTIONS, agent: 'chatgpt' } as const;

/** Stands in for Claude Code: it speaks the same messages, and does what the user text says. */
const FAKE = String.raw`
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const args = process.argv.slice(2);
const session = '11111111-1111-4111-8111-111111111111';
const say = (message) => process.stdout.write(JSON.stringify(message) + '\n');
const waiting = new Map();
let count = 0;
const ask = (request) => new Promise((resolve) => {
  const request_id = 'request-' + count++;
  waiting.set(request_id, resolve);
  say({ type: 'control_request', request_id, request });
});
const result = (text, more = {}) =>
  say({ type: 'result', subtype: 'success', is_error: false, result: text, session_id: session, ...more });
const speak = (text) => say({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const stream = (event) => say({ type: 'stream_event', event });
const use = (id, name, input) =>
  say({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
const used = (id, content, is_error = false) =>
  say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } });

async function run(content) {
  const text = typeof content === 'string' ? content : content.at(-1).text;
  if (args.includes('--no-session-persistence')) {
    if (args[args.indexOf('--model') + 1] === 'haiku' && args[args.indexOf('--tools') + 1] === '') {
      return result('"' + text + '"\nExtra explanation');
    }
    if (args[args.indexOf('--tools') + 1] !== '' || !text.includes('2. hello')) process.exit(1);
    const group = { id: 'A', title: 'Both', tasks: [2, 1], after: [], model: 'big', effort: 'low' };
    return result(JSON.stringify({ groups: [group] }));
  }
  if (text === 'limited') {
    say({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 4102444800 } });
    say({ type: 'assistant', error: 'rate_limit', message: { content: [{ type: 'text', text: 'Limit' }] } });
    return result('Limit', { is_error: true });
  }
  if (text.startsWith('put ')) writeFileSync('door.txt', text.slice(4));
  const resumed = args[args.indexOf('--resume') + 1];
  if (args.includes('--resume') && text === 'forgotten') {
    process.stderr.write('No conversation found with session ID: ' + resumed);
    process.exit(1);
  }
  say({ type: 'system', subtype: 'init', session_id: session });
  if (text === 'args') speak(JSON.stringify({ args, content }));
  if (text === 'hello') {
    stream({ type: 'message_start' });
    stream({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    for (const part of ['Hi ', 'there\u2028!']) {
      stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: part } });
    }
    stream({ type: 'content_block_stop', index: 0 });
    speak('Hi there\u2028!');
  }
  if (text === 'write') {
    const input = { file_path: 'a.txt', content: 'a' };
    use('tool-1', 'Write', input);
    const suggestion = { type: 'setMode', mode: 'acceptEdits', destination: 'localSettings' };
    const answer = await ask({
      subtype: 'can_use_tool', tool_name: 'Write', input, permission_suggestions: [suggestion],
    });
    used('tool-1', answer.message ?? 'written', answer.behavior === 'deny');
    speak(JSON.stringify(answer));
  }
  if (text === 'tools') {
    const call = (method, params) => ask({
      subtype: 'mcp_message', server_name: 'easel', message: { jsonrpc: '2.0', id: 7, method, params },
    });
    const list = await call('tools/list');
    const packaged = list.mcp_response.result.tools.find(({ name }) => name.startsWith('maps_'));
    if (packaged) {
      const name = 'mcp__easel__' + packaged.name;
      const input = { name: 'Oak' };
      use('tool-9', name, input);
      const { behavior } = await ask({ subtype: 'can_use_tool', tool_name: name, input });
      const done = await call('tools/call', { name: packaged.name, arguments: input });
      used('tool-9', behavior + ' ' + done.mcp_response.result.content[0].text);
    }
    const good = await call('tools/call', { name: 'get_scene', arguments: { object: 'x' } });
    const bad = await call('tools/call', { name: 'explode', arguments: {} });
    speak(JSON.stringify([list.mcp_response.result.tools.length > 10, good.mcp_response, bad.mcp_response]));
  }
  if (text === 'hang') {
    use('tool-2', 'Bash', { command: 'sleep 100' });
    return;
  }
  if (text === 'crash') {
    process.stderr.write('out of luck');
    process.exit(3);
  }
  if (text === 'count') {
    speak('Counted');
    const usage = { input_tokens: 5, cache_creation_input_tokens: 95, cache_read_input_tokens: 900, output_tokens: 20 };
    return result('Counted', { usage });
  }
  if (text === 'fail') return result(undefined, { subtype: 'error_during_execution', errors: ['Overloaded'] });
  result(text === '/cost' ? 'It was cheap' : 'Hi there\u2028!');
}

createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line);
  if (message.type === 'control_response') {
    waiting.get(message.response.request_id)(message.response.response);
  } else if (message.type === 'control_request') {
    const { request_id, request } = message;
    const models = [
      { value: 'default', displayName: 'Default', description: 'Best' },
      { value: 'big', displayName: 'Big', supportedEffortLevels: ['low', 'huge'] },
    ];
    const limits = existsSync('usage.json') ? JSON.parse(readFileSync('usage.json', 'utf8')) : null;
    const answers = { initialize: { models }, get_usage: { rate_limits: limits } };
    const response = answers[request.subtype] ?? {};
    say({ type: 'control_response', response: { subtype: 'success', request_id, response } });
    if (request.subtype === 'interrupt') result(undefined, { subtype: 'error_during_execution', is_error: true });
  } else run(message.message.content);
}).on('close', () => process.exit(0));
`;

let root: string;
let service: ClaudeService;
let updates: ChatUpdate[];
let packageInstructions: string;
let packageTools: PackageTool[];
const callTool = vi.fn(() => Promise.resolve({ text: 'the scene' }));
const reloadProject = vi.fn();
const saveProject = vi.fn(() => Promise.resolve());
const describeEditor = vi.fn(() => Promise.resolve({ editor: 'Main', project: 'No scripts' }));
const sendTasks = vi.fn();
const workEnded = vi.fn();
const inTurn = <T>(action: () => Promise<T>): Promise<T> => action();

function start(): ClaudeService {
  return new ClaudeService({
    root,
    folder: join(root, '.program files'),
    instructions: 'Be nice.',
    packageInstructions: () => packageInstructions,
    packageTools: () => packageTools,
    home: root,
    send: (update) => updates.push(structuredClone(update)),
    callTool,
    reloadProject,
    saveProject,
    describeEditor,
    sendTasks,
    workEnded,
    inTurn,
    find: (agent) => ({
      command: process.execPath,
      args: [agent === 'chatgpt' ? FAKE_CODEX : join(root, 'claude.mjs')],
      needsShell: false,
    }),
  });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-claude-'));
  writeFileSync(join(root, 'claude.mjs'), FAKE);
  updates = [];
  packageInstructions = '';
  packageTools = [];
  vi.clearAllMocks();
  service = start();
});

afterEach(async () => {
  service.dispose();
  // Windows keeps the folder that a program runs in until it has ended.
  await vi.waitFor(() => rmSync(root, { recursive: true, force: true }), { timeout: 5000 });
});

function send(text: string, id: string | null = null, options = DEFAULT_CHAT_OPTIONS): string {
  const message = { text, editor: 'Main is open.', project: 'It has no scripts.' };
  return service.send(id, message, { ...options }).id;
}

const wait = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 10_000 });

/** The chat when Claude is done with the last message. */
async function finished(id: string): Promise<Chat> {
  await wait(() => expect(service.open(id).state).toBe('idle'));
  return service.open(id);
}

async function say(text: string, id: string | null = null): Promise<Chat> {
  return finished(send(text, id));
}

async function request(id: string): Promise<PermissionRequest> {
  await wait(() => expect(service.open(id).state).toBe('waiting'));
  return service.open(id).requests[0]!;
}

const shown = (items: readonly ChatItem[]): string[] =>
  items.map((item) => {
    if (item.kind === 'usage') return `${item.input} ${item.cached} ${item.output}`;
    return item.kind === 'tool' ? `${item.name} ${item.state}` : item.text;
  });

it('shows a reply once, as it arrives', async () => {
  const chat = await say('hello');
  expect(chat.title).toBe('hello');
  expect(shown(chat.items)).toEqual(['hello', 'Hi there\u2028!']);
  expect(updates.at(-1)!.chat.state).toBe('idle');
  const models = updates.find((update) => update.models)!.models!;
  expect(Object.keys(models)).toEqual(['claude']);
  expect(models.claude!.map(({ value }) => value)).toEqual([null, 'big']);
  expect(models.claude![1]!.efforts).toEqual(['low']);
});

it('chats with ChatGPT, and goes on with it after a restart', async () => {
  const { id, options } = await finished(send('hello', null, CHATGPT));
  expect(options.agent).toBe('chatgpt');
  expect(shown(service.open(id).items)).toEqual(['hello', 'Hi there!']);
  // Until the versions from before and after are kept, which the next service would run into.
  await wait(() => expect(updates.filter(({ history }) => history)).toHaveLength(2));
  service.dispose();
  const file = join(root, '.easel/chats', `${id}.json`);
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ options: { agent: 'chatgpt' } });

  service = start();
  expect(service.read().chats).toMatchObject([{ id, options: { agent: 'chatgpt' } }]);
  await finished(send('edit', id, { ...CHATGPT, edits: 'accept' }));
  expect(shown(service.open(id).items).slice(2)).toEqual(['edit', 'Edit done', 'accept']);
  expect(readFileSync(join(root, 'codex-calls.jsonl'), 'utf8')).toContain('"thread/resume"');
  // What was said is with one program, so the other cannot go on with it.
  expect(() => send('hello', id)).toThrow();
});

it('starts over when Codex lost the conversation', async () => {
  const { id } = await finished(send('hello', null, CHATGPT));
  await wait(() => expect(updates.filter(({ history }) => history)).toHaveLength(2));
  service.dispose();
  service = start();
  writeFileSync(join(root, 'forgetful'), '');
  await finished(send('hello', id, CHATGPT));
  expect(shown(service.open(id).items).slice(2)).toEqual([
    'hello',
    expect.stringContaining('no longer has this conversation'),
    'Hi there!',
  ]);
});

it('asks Codex for its models before there is a chat', async () => {
  const models = await service.readModels('chatgpt');
  expect(models.map(({ value }) => value)).toEqual([null, 'gpt-big']);
  expect(service.read().agents.chatgpt.models).toEqual(models);
  expect(service.read().chats).toEqual([]);
});

it('says when nobody is signed in to ChatGPT', async () => {
  writeFileSync(join(root, 'signed-out'), '');
  await expect(service.readModels('chatgpt')).rejects.toThrow('codex login');
  const { items } = await finished(send('hello', null, CHATGPT));
  expect(items.at(-1)).toMatchObject({ tone: 'error' });
  expect(shown(items).at(-1)).toContain('codex login');
});

it('tells what is open, and about the project when that is new', async () => {
  const first = await say('args');
  const read = (chat: Chat): { content: { text: string }[] } =>
    JSON.parse(shown(chat.items).at(-1)!) as { content: { text: string }[] };
  expect(read(first).content[0]!.text).toContain('Main is open.\n\nIt has no scripts.');
  const second = await say('args', first.id);
  expect(read(second).content[0]!.text).toContain('Main is open.');
  expect(read(second).content[0]!.text).not.toContain('It has no scripts.');
});

it('starts again with other options, in the same conversation', async () => {
  const { id } = await say('hello');
  send('args', id, { agent: 'claude', model: 'opus', effort: 'high', edits: 'accept' });
  const { args } = JSON.parse(shown((await finished(id)).items).at(-1)!) as { args: string[] };
  expect(args.join(' ')).toContain('--permission-mode acceptEdits --model opus --effort high');
  expect(args.at(-1)).toBe('11111111-1111-4111-8111-111111111111');
});

it('waits for a permission, and remembers it only for the chat', async () => {
  const id = send('write');
  const { id: asked, tool, canRemember } = await request(id);
  expect([tool, canRemember]).toEqual(['Write', true]);
  service.answer(id, asked, { allow: true, remember: true });
  const { items } = await finished(id);
  expect(shown(items)[1]).toBe('Write done');
  expect(JSON.parse(shown(items)[2]!)).toEqual({
    behavior: 'allow',
    updatedInput: { file_path: 'a.txt', content: 'a' },
    updatedPermissions: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }],
  });
  expect(reloadProject).toHaveBeenCalled();
  expect(saveProject).toHaveBeenCalledOnce();
});

it('no longer asks once everything is allowed in a chat, also after a restart', async () => {
  const id = send('write');
  service.answer(id, (await request(id)).id, { allow: true, everything: true });
  expect((await finished(id)).options.edits).toBe('all');
  await wait(() => expect(updates.filter(({ history }) => history)).toHaveLength(2));
  service.dispose();
  service = start();
  updates = [];
  const { options } = service.open(id);
  await finished(send('write', id, options));
  expect(updates.some(({ requests }) => requests.length > 0)).toBe(false);
  expect(shown(service.open(id).items)).toContain('Write done');

  // The task list has a choice of its own, which does not take it back.
  const message = { text: 'hello', editor: '', project: '' };
  service.sendTask(id, '', message, DEFAULT_CHAT_OPTIONS);
  expect((await finished(id)).options.edits).toBe('all');
  expect((await say('hello')).options.edits).toBe('ask');
});

it('allows what is asked already, but still asks the questions of the AI', async () => {
  const id = send('command', null, CHATGPT);
  await request(id);
  const all = { ...CHATGPT, edits: 'all' } as const;
  service.configure(id, all);
  expect(shown((await finished(id)).items).at(-1)).toBe('accept');
  send('question', id, all);
  expect((await request(id)).tool).toBe('AskUserQuestion');
});

it('passes on why something is not allowed', async () => {
  const id = send('write');
  service.answer(id, (await request(id)).id, { allow: false, message: 'Use b.txt' });
  const { items } = await finished(id);
  expect(items[1]).toMatchObject({ state: 'failed' });
  expect(shown(items)[2]).toContain('said: Use b.txt');
  expect(saveProject).not.toHaveBeenCalled();
});

it('runs the tools of Easel', async () => {
  const { items } = await say('tools');
  expect(callTool).toHaveBeenCalledExactlyOnceWith('get_scene', { object: 'x' });
  const content = [{ type: 'text', text: 'the scene' }];
  expect(JSON.parse(shown(items).at(-1)!)).toEqual([
    true,
    { jsonrpc: '2.0', id: 7, result: { content, isError: false } },
    {
      jsonrpc: '2.0',
      id: 7,
      result: { content: [{ type: 'text', text: 'There is no tool explode.' }], isError: true },
    },
  ]);
});

it('runs queued messages in order and leaves deleted messages out of the chat and history', async () => {
  const id = send('write');
  const permission = await request(id);
  send('put deleted', id);
  send('put first', id);
  send('put second', id);
  const { queue, items, state } = service.open(id);
  expect(state).toBe('waiting');
  expect(shown(items)).not.toContain('put first');
  expect(queue.map(({ text }) => text)).toEqual(['put deleted', 'put first', 'put second']);
  service.deleteQueued(id, queue[0]!.id);
  expect(updates.at(-1)?.queue).toEqual(queue.slice(1));
  service.answer(id, permission.id, { allow: true });
  const done = await finished(id);
  expect(done.queue).toEqual([]);
  expect(workEnded).toHaveBeenCalledOnce();
  expect(shown(done.items.filter(({ kind }) => kind === 'user'))).toEqual([
    'write',
    'put first',
    'put second',
  ]);
  expect(readFileSync(join(root, 'door.txt'), 'utf8')).toBe('second');
  const { entries } = await service.history();
  expect(entries.map(({ message }) => message?.text)).toEqual(['put second', 'put first', 'write']);
  expect(entries[0]!.before).toBe(entries[1]!.after);
});

it('stops only the current message and ignores a late delete after the next starts', async () => {
  const id = send('hang');
  await wait(() => expect(service.open(id).items).toHaveLength(2));
  send('write', id);
  send('write', id);
  const [first, second] = service.open(id).queue;
  service.stop(id);
  const permission = await request(id);
  service.deleteQueued(id, first!.id);
  expect(service.open(id).queue).toEqual([second]);
  expect(service.open(id).requests).toEqual([permission]);
  service.deleteQueued(id, second!.id);
  service.answer(id, permission.id, { allow: true });
  expect(shown((await finished(id)).items).slice(0, 4)).toEqual([
    'hang',
    'Bash stopped',
    'Stopped.',
    'write',
  ]);
});

it('keeps queued messages with their ChatGPT chat while another chat runs', async () => {
  const id = send('command', null, CHATGPT);
  const permission = await request(id);
  send('hello', id, CHATGPT);
  const other = await say('/cost');
  expect(other.queue).toEqual([]);
  expect(service.open(id).queue).toMatchObject([{ text: 'hello' }]);
  service.answer(id, permission.id, { allow: true });
  expect(shown((await finished(id)).items).slice(-2)).toEqual(['hello', 'Hi there!']);
});

it('stops, and can go on afterwards', async () => {
  const id = send('hang');
  await wait(() => expect(service.open(id).items).toHaveLength(2));
  service.stop(id);
  expect(shown((await finished(id)).items)).toEqual(['hang', 'Bash stopped', 'Stopped.']);
  expect(workEnded).not.toHaveBeenCalled();
  expect(shown((await say('hello', id)).items).at(-1)).toBe('Hi there\u2028!');
});

it('stops while it waits for a permission', async () => {
  const id = send('write');
  await request(id);
  send('/cost', id);
  service.stop(id);
  const { items, requests } = await finished(id);
  expect(requests).toEqual([]);
  expect(shown(items).slice(-3)).toEqual(['Stopped.', '/cost', 'It was cheap']);
});

it('shows results of commands, and errors', async () => {
  expect(shown((await say('/cost')).items)).toEqual(['/cost', 'It was cheap']);
  expect((await say('fail')).items.at(-1)).toMatchObject({ tone: 'error', text: 'Overloaded' });
  expect((await say('crash')).items.at(-1)).toMatchObject({ tone: 'error', text: 'out of luck' });
});

it('shows and keeps the tokens of each answer', async () => {
  const { id, items } = await say('count');
  expect(shown(items)).toEqual(['count', 'Counted', '100 900 20']);
  await wait(() => expect(updates.filter(({ history }) => history)).toHaveLength(2));
  service.dispose();
  service = start();
  expect(service.open(id).items).toEqual(items);
});

it('goes on with a chat after a restart', async () => {
  const { id } = await say('hello');
  service.dispose();
  expect(readFileSync(join(root, '.easel/chats/.gitignore'), 'utf8')).toBe('*\n');
  service = start();
  expect(service.read().chats).toMatchObject([{ id, title: 'hello', state: 'idle' }]);
  expect(shown(service.open(id).items)).toEqual(['hello', 'Hi there\u2028!']);
  const { args } = JSON.parse(shown((await say('args', id)).items).at(-1)!) as { args: string[] };
  expect(args).toContain('--resume');
});

it('starts over when Claude Code lost the conversation', async () => {
  const { id } = await say('hello');
  service.dispose();
  service = start();
  const texts = shown((await say('forgotten', id)).items);
  expect(texts.slice(2)).toEqual([
    'forgotten',
    expect.stringContaining('no longer has this conversation'),
    'Hi there\u2028!',
  ]);
});

it('deletes a chat', async () => {
  const { id } = await say('hello');
  service.remove(id);
  expect(service.read().chats).toEqual([]);
  expect(readdirSync(join(root, '.easel/chats'))).toEqual(['.gitignore']);
  expect(() => service.open(id)).toThrow('does not exist');
  expect(() => service.remove('../../claude')).toThrow('does not exist');
  expect(existsSync(join(root, 'claude.mjs'))).toBe(true);
});

it('goes back to before and after a message, and tells Claude', async () => {
  const door = join(root, 'door.txt');
  writeFileSync(door, 'mine');
  const { id } = await say('put red');
  await say('put blue', id);
  const { entries, limit } = await service.history();
  expect(limit).toBe(10);
  expect(entries.map(({ message }) => message!.text)).toEqual(['put blue', 'put red']);
  expect(entries[1]!.changed).toEqual({ count: 1, paths: ['door.txt'] });
  await wait(() => expect(updates.filter(({ history }) => history)).toHaveLength(4));

  const history = await service.goBack({ entry: entries[1]!.id, side: 'before' });
  expect(readFileSync(door, 'utf8')).toBe('mine');
  expect(history.current).toBe(entries[1]!.before);
  expect(service.open(id).items.at(-1)).toMatchObject({
    kind: 'notice',
    text: 'You took the project back to before “put red”.',
  });
  // Also after a restart.
  service.dispose();
  service = start();
  expect(shown((await say('args', id)).items).at(-1)).toContain(
    'took all files of the project back',
  );
  expect(shown((await say('args', id)).items).at(-1)).not.toContain('took all files');

  await service.goBack({ entry: entries[0]!.id, side: 'after' });
  expect(readFileSync(door, 'utf8')).toBe('blue');
});

it('gives Claude the instructions of packages, also in a chat that goes on', async () => {
  const instructionsOf = (chat: Chat): string => {
    const { args, content } = JSON.parse(shown(chat.items).at(-1)!) as {
      args: string[];
      content: { text: string }[];
    };
    expect(content[0]!.text).not.toContain('inventory');
    return readFileSync(args[args.indexOf('--append-system-prompt-file') + 1]!, 'utf8');
  };
  const first = await say('args');
  expect(instructionsOf(first)).toBe('Be nice.');
  packageInstructions = 'Use the inventory.';
  const second = await say('args', first.id);
  expect(instructionsOf(second)).toBe('Be nice.\n\nUse the inventory.');
  expect(shown(second.items).at(-1)).toContain('--resume');
  packageInstructions = '';
  expect(instructionsOf(await say('args', first.id))).toBe('Be nice.');
});

it.each([DEFAULT_CHAT_OPTIONS, CHATGPT])(
  'gives $agent the tools of packages, also in a chat that goes on',
  async (options) => {
    const { id, items } = await finished(send('tools', null, options));
    expect(shown(items).join()).not.toContain('maps');
    const inputSchema = { type: 'object', properties: {} };
    const about = { package: 'maps', title: 'Maps: Plant', description: 'Plants.', inputSchema };
    packageTools = [{ ...about, name: 'maps_plant', changes: true }];
    callTool.mockClear();
    saveProject.mockClear();
    const chat = await finished(send('tools', id, options));
    expect(callTool).toHaveBeenCalledWith('maps_plant', { name: 'Oak' });
    // The editor saved it already, like after the tools of Easel.
    expect(saveProject).not.toHaveBeenCalled();
    const planted = { name: 'mcp__easel__maps_plant', title: 'Maps: Plant', state: 'done' };
    expect(chat.items.findLast(({ kind }) => kind === 'tool')).toMatchObject(planted);
    service.dispose();
    packageTools = [];
    service = start();
    expect(service.open(id).items).toContainEqual(expect.objectContaining(planted));
    expect(
      shown((await finished(send('tools', id, options))).items)
        .slice(-2)
        .join(),
    ).not.toContain('maps');
  },
);

it('tells ChatGPT about other instructions of packages once, as it keeps the first', async () => {
  const calls = (method: string): Record<string, unknown>[] =>
    readFileSync(join(root, 'codex-calls.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { method?: string; params: Record<string, unknown> })
      .filter((call) => call.method === method)
      .map(({ params }) => params);
  const tell = async (id: string | null): Promise<string> => {
    const chat = await finished(send('hello', id, CHATGPT));
    chatId = chat.id;
    return JSON.stringify(calls('turn/start').at(-1));
  };
  let chatId = '';
  packageInstructions = 'Use the inventory.';
  expect(await tell(null)).not.toContain('inventory');
  expect(calls('thread/start').at(-1)).toMatchObject({
    developerInstructions: 'Be nice.\n\nUse the inventory.',
  });

  packageInstructions = 'Use the bag.';
  expect(await tell(chatId)).toContain('Use the bag.');
  expect(calls('thread/resume').at(-1)).toMatchObject({
    developerInstructions: 'Be nice.\n\nUse the bag.',
  });
  service.dispose();
  service = start();
  expect(await tell(chatId)).not.toContain('bag');
  packageInstructions = '';
  expect(await tell(chatId)).toContain('no longer have instructions');
  expect(await tell(chatId)).not.toContain('no longer');
});

it('drafts a short commit subject outside chat with the chosen AI and reuses an identical request', async () => {
  expect(await service.commitMessage('claude', 'Move the door')).toBe('Move the door');
  for (let i = 0; i < 2; i++) {
    expect(await service.commitMessage('chatgpt', 'Move the door')).toBe('Hi there!');
  }
  const file = join(root, '.program files', 'commit', 'codex-calls.jsonl');
  const calls = readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { method: string });
  expect(calls.map((call) => call.method)).not.toContain('model/list');
  expect(calls.find((call) => call.method === 'thread/start')).toMatchObject({
    params: { ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never' },
  });
  expect(calls.filter((call) => call.method === 'turn/start')).toMatchObject([
    { params: { effort: 'low', input: [{ text: 'Move the door' }] } },
  ]);
  expect(service.read().chats).toEqual([]);
  expect(updates).toEqual([]);
  expect((await service.history()).entries).toEqual([]);
});

it('plans the task list, and does a group in one chat', async () => {
  await say('hello'); // tells which models there are
  workEnded.mockClear();
  service.tasks.change({ kind: 'add', texts: ['args', 'hello'] });
  service.tasks.change({ kind: 'start' });
  await wait(() => expect(service.tasks.read().state).toBe('idle'));
  const { tasks, groups, problem } = service.tasks.read();
  expect(problem).toBeNull();
  expect(tasks.map(({ state }) => state)).toEqual(['done', 'done']);
  expect(groups).toMatchObject([{ title: 'Both', model: 'big', effort: 'low' }]);
  expect(sendTasks).toHaveBeenCalled();
  expect(workEnded).toHaveBeenCalledOnce();

  const chat = service.open(groups[0]!.chat!);
  expect(chat.title).toBe('Both');
  const texts = shown(chat.items);
  expect(texts.slice(0, 3)).toEqual(['hello', 'Hi there\u2028!', 'args']);
  const { args } = JSON.parse(texts[3]!) as { args: string[] };
  expect(args.join(' ')).toContain('--model big --effort low');
  expect(texts[3]).toContain('task list of the user');
  expect(tasks[1]!.result).toBe('Hi there\u2028!');
});

it('plans the task list with ChatGPT, and has it do the group', async () => {
  service.tasks.change({ kind: 'add', texts: ['think', 'hello'] });
  service.tasks.change({ kind: 'agent', agent: 'chatgpt' });
  service.tasks.change({ kind: 'start' });
  await wait(() => expect(service.tasks.read().state).toBe('idle'));
  const { tasks, groups, problem } = service.tasks.read();
  expect(problem).toBeNull();
  expect(tasks.map(({ state }) => state)).toEqual(['done', 'done']);
  const about = { agent: 'chatgpt', model: 'gpt-big', effort: 'low' };
  expect(groups).toMatchObject([{ title: 'Both', ...about }]);
  const chat = service.open(groups[0]!.chat!);
  expect(chat).toMatchObject({ title: 'Both', options: about });
  expect(shown(chat.items).slice(0, 3)).toEqual(['hello', 'Hi there!', 'think']);
});

it('says why ChatGPT could not plan the task list', async () => {
  writeFileSync(join(root, 'signed-out'), '');
  service.tasks.change({ kind: 'add', texts: ['think', 'hello'] });
  service.tasks.change({ kind: 'agent', agent: 'chatgpt' });
  service.tasks.change({ kind: 'plan' });
  await wait(() => expect(service.tasks.read().state).toBe('idle'));
  expect(service.tasks.read().problem).toContain('codex login');
});

it('waits with the task list when the usage limit is reached', async () => {
  service.tasks.change({ kind: 'add', texts: ['hello', 'hello'] });
  service.tasks.change({ kind: 'plan' });
  await wait(() => expect(service.tasks.read().groups).toHaveLength(1));
  service.dispose();
  // The planner that stands in only knows this list.
  const file = join(root, '.easel/tasks/tasks.json');
  writeFileSync(file, readFileSync(file, 'utf8').replaceAll('"hello"', '"limited"'));
  service = start();
  service.tasks.change({ kind: 'start' });
  await wait(() => expect(service.tasks.read().state).toBe('limited'));
  expect(service.tasks.read().resumesAt).toBe(4_102_444_860_000);
  // The chat says it once.
  const { chat } = service.tasks.read().groups[0]!;
  expect(shown(service.open(chat!).items)).toEqual(['limited', 'Limit']);
});

/** Sets how much of the session of the plan is used, and when it resets. */
function use(percent: number, resetsAt = Date.now() + 3_600_000): void {
  const session = { utilization: percent, resets_at: new Date(resetsAt).toISOString() };
  writeFileSync(join(root, 'usage.json'), JSON.stringify({ five_hour: session }));
  writeFileSync(join(root, 'used'), String(percent));
}
const paused = (id: string) => wait(() => expect(service.open(id).pause).not.toBeNull());

it('asks before it sends a message with little usage left, and sends it after the reset', async () => {
  use(93);
  const id = send('hello');
  await paused(id);
  expect(workEnded).not.toHaveBeenCalled();
  const held = service.open(id);
  expect(held).toMatchObject({ title: 'hello', state: 'idle', items: [] });
  expect(held.pause).toMatchObject({ left: 7, resumesAt: null });
  expect(held.queue.map(({ text }) => text)).toEqual(['hello']);

  service.answerPause(id, 'wait');
  expect(service.open(id).pause!.resumesAt).toBe(held.pause!.resetsAt! + 60_000);
  const now = vi.spyOn(Date, 'now').mockReturnValue(held.pause!.resetsAt! + 61_000);
  try {
    use(0, held.pause!.resetsAt! + 20_000_000);
    await vi.waitFor(() => expect(service.open(id).items).not.toEqual([]), { timeout: 9000 });
  } finally {
    now.mockRestore();
  }
  expect(shown((await finished(id)).items)).toEqual(['hello', 'Hi there\u2028!']);
  expect(service.open(id).queue).toEqual([]);
}, 15_000);

it('sends a message anyway, or takes back one that was not sent', async () => {
  use(95);
  const id = send('hello', null, CHATGPT);
  await paused(id);
  service.answerPause(id, 'now');
  expect(shown((await finished(id)).items)).toEqual(['hello', 'Hi there!']);
  send('think', id, CHATGPT);
  await paused(id);
  service.answerPause(id, 'cancel');
  expect(service.open(id)).toMatchObject({ pause: null, queue: [], state: 'idle' });
  const other = send('hello');
  await paused(other);
  service.answerPause(other, 'cancel');
  expect(service.read().chats.map((chat) => chat.id)).toEqual([id]);
});

it('goes on with a message after the limit was reached in the middle of it', async () => {
  for (const options of [DEFAULT_CHAT_OPTIONS, CHATGPT]) {
    const id = send('limited', null, options);
    await paused(id);
    expect(workEnded).not.toHaveBeenCalled();
    expect(service.open(id).pause).toEqual({
      left: 0,
      resetsAt: 4_102_444_800_000,
      resumesAt: null,
    });
    send('hello', id, options);
    service.answerPause(id, 'wait');
    expect(service.open(id)).toMatchObject({ state: 'idle', queue: [{ text: 'hello' }] });
    expect(service.open(id).pause!.resumesAt).toBe(4_102_444_860_000);
    const now = vi.spyOn(Date, 'now').mockReturnValue(4_102_444_861_000);
    try {
      await vi.waitFor(() => expect(service.open(id).pause).toBeNull(), { timeout: 9000 });
      const { items } = await finished(id);
      const said = items.filter(({ kind }) => kind === 'user');
      expect(shown(said)).toEqual(['limited', 'Continue', 'hello']);
      expect(workEnded).toHaveBeenCalledOnce();
      workEnded.mockClear();
    } finally {
      now.mockRestore();
    }
  }
}, 30_000);

it('does not go back while Claude works', async () => {
  const first = await say('put red');
  const [entry] = (await service.history()).entries;
  const id = send('hang', first.id);
  await expect(service.goBack({ entry: entry!.id, side: 'before' })).rejects.toThrow(
    'still working',
  );
  service.stop(id);
  await finished(id);
});

it('says when the program is not there', async () => {
  service.dispose();
  service = new ClaudeService({
    root,
    folder: root,
    instructions: '',
    packageInstructions: () => '',
    packageTools: () => [],
    home: root,
    send: () => undefined,
    callTool,
    reloadProject,
    saveProject,
    describeEditor,
    sendTasks,
    workEnded,
    inTurn,
    find: () => null,
  });
  const { claude, chatgpt } = service.read().agents;
  expect([claude.program, chatgpt.program]).toEqual([null, null]);
  expect((await say('hello')).items.at(-1)).toMatchObject({ tone: 'error' });
});

it('leaves what is not chosen to the settings of the user', () => {
  const files = { tools: 'tools.json', instructions: 'instructions.md' };
  const args = claudeArguments(DEFAULT_CHAT_OPTIONS, null, files);
  for (const name of ['--model', '--effort', '--permission-mode', '--resume']) {
    expect(args).not.toContain(name);
  }
});
