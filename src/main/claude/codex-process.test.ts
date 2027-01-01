import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ChatItem } from '../../shared/claude';
import { asRecord } from '../../shared/records';
import type { Message } from './claude-process';
import { CodexProcess, type CodexOptions } from './codex-process';
import { readDiff } from './codex-items';
import { answerToolServer } from './tool-server';
import { Transcript } from './transcript';

const FAKE = join(import.meta.dirname, 'fake-codex.mjs');

let root: string;
let codex: CodexProcess;
let messages: Message[];
let ended: string | null;
let items: ChatItem[];
/** What the user answers to requests. */
const decide = vi.fn((_request: Message): Message => ({ behavior: 'allow' }));

function start(options: Partial<CodexOptions> = {}): CodexProcess {
  items = [];
  messages = [];
  ended = null;
  const transcript = new Transcript(items, () => undefined);
  return new CodexProcess(
    {
      program: { command: process.execPath, args: [FAKE], needsShell: false },
      cwd: root,
      env: process.env,
      chat: { model: null, effort: null, edits: 'ask' },
      session: null,
      instructions: 'Be nice.',
      ...options,
    },
    {
      message: (message) => {
        messages.push(message);
        transcript.receive(message);
      },
      request: async (_id, request) => {
        if (request.subtype !== 'mcp_message') return decide(request);
        const call = () => Promise.resolve({ text: 'the scene' });
        return { mcp_response: await answerToolServer(asRecord(request.message), [], call) };
      },
      cancelled: () => undefined,
      ended: (errors) => (ended = errors),
    },
  );
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-codex-'));
  vi.clearAllMocks();
  codex = start();
});
afterEach(async () => {
  codex.kill();
  await vi.waitFor(() => rmSync(root, { recursive: true, force: true }), { timeout: 5000 });
});

const wait = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 10_000 });
const isResult = ({ type }: Message): boolean => type === 'result';
async function result(): Promise<Message> {
  await wait(() => expect(messages.some(isResult)).toBe(true));
  return messages.find(isResult)!;
}
async function say(content: unknown): Promise<Message> {
  messages.length = 0;
  codex.send({ type: 'user', message: { role: 'user', content } });
  return result();
}
/** What the program was asked, by the name of the method. */
function calls(method: string): Record<string, unknown>[] {
  const lines = readFileSync(join(root, 'codex-calls.jsonl'), 'utf8').trim().split('\n');
  return lines
    .map((line) => JSON.parse(line) as { method: string; params: Record<string, unknown> })
    .filter((entry) => entry.method === method)
    .map(({ params }) => params);
}
const shown = (): unknown[] =>
  items.map((item) => {
    if (item.kind === 'usage') return item;
    return item.kind === 'tool' ? [item.name, item.input, item.state] : item.text;
  });

it('lists the models that are not hidden', async () => {
  const { models } = await codex.request({ subtype: 'initialize' });
  expect(models).toEqual([
    { value: 'default', displayName: 'Default model' },
    {
      value: 'gpt-big',
      displayName: 'GPT Big',
      description: 'For hard things',
      supportedEffortLevels: ['low', 'huge'],
    },
  ]);
});

it('shows a reply once, as it arrives', async () => {
  const input = [
    { type: 'text', text: 'Main is open.' },
    { type: 'text', text: 'hello' },
  ];
  const done = await say(input);
  expect(shown()).toEqual(['Hi there!']);
  expect(messages.filter(({ type }) => type === 'stream_event').length).toBeGreaterThan(2);
  expect(done).toMatchObject({
    subtype: 'success',
    result: 'Hi there!',
    session_id: '01a28fb5-35a0-7720-901d-c28fcb495cbf',
  });
  expect(calls('turn/start')[0]).toEqual({
    threadId: '01a28fb5-35a0-7720-901d-c28fcb495cbf',
    input,
  });
});

it('tells the tokens of each answer, not of the whole conversation', async () => {
  const usage = { input_tokens: 120, cache_read_input_tokens: 100, output_tokens: 15 };
  expect(await say('count')).toMatchObject({ usage });
  expect(await say('count')).toMatchObject({ usage });
});

it('starts with the choices of the chat', async () => {
  await say('hello');
  expect(calls('thread/start')[0]).toMatchObject({
    cwd: root,
    approvalPolicy: 'untrusted',
    sandbox: 'read-only',
    developerInstructions: 'Be nice.',
  });
  expect(calls('thread/start')[0]).not.toHaveProperty('model');
  codex.kill();
  await wait(() => expect(ended).not.toBeNull());
  const chat = { model: 'gpt-big', effort: 'low', edits: 'accept' } as const;
  codex = start({ chat, session: 'known' });
  await say('hello');
  expect(calls('thread/resume')[0]).toMatchObject({
    threadId: 'known',
    model: 'gpt-big',
    sandbox: 'workspace-write',
  });
  expect(calls('turn/start')[1]).toMatchObject({ effort: 'low' });
});

it('shows thoughts and the plan', async () => {
  await say('think');
  const todos = [
    { content: 'Look', status: 'completed' },
    { content: 'Build', status: 'in_progress' },
  ];
  expect(shown()).toEqual(['Hmm.', ['TodoWrite', { todos }, 'done']]);
});

it('asks before commands, and shows those that only read as such', async () => {
  await say('command');
  expect(decide).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      tool_name: 'Bash',
      decision_reason: 'Needs the network',
      input: {
        command: '"C:\\\\Windows\\\\powershell.exe" -Command \'npm install\'',
        description: 'npm install',
      },
    }),
  );
  expect(items[0]).toMatchObject({ name: 'Bash', state: 'done', output: 'ok' });
  expect(shown()[1]).toBe('accept');
  decide.mockReturnValueOnce({ behavior: 'allow', updatedPermissions: [] });
  await say('command');
  expect(shown().at(-1)).toBe('acceptForSession');
  await say('read');
  expect(items.at(-1)).toMatchObject({ name: 'Read', input: { file_path: 'a.txt' }, output: 'a' });
});

it('passes on why something is not allowed', async () => {
  decide.mockReturnValueOnce({ behavior: 'deny', message: 'Use pnpm' });
  await say('command');
  expect(shown()[1]).toBe('decline');
  expect(items[0]).toMatchObject({ state: 'failed' });
  expect(calls('turn/steer')[0]).toMatchObject({
    expectedTurnId: 'turn-1',
    input: [{ type: 'text', text: 'Use pnpm' }],
  });
});

it('asks before it edits, unless the user allowed that in the project', async () => {
  await say('edit');
  const input = {
    file_path: 'src/walk.mjs',
    old_string: 'a\nspeed = 1;',
    new_string: 'a\nspeed = 2;',
  };
  expect(decide.mock.calls[0]![0]).toMatchObject({ tool_name: 'Edit', input });
  expect(shown()).toEqual([['Edit', input, 'done'], 'accept']);
  codex.kill();
  await wait(() => expect(ended).not.toBeNull());
  decide.mockClear();
  codex = start({ chat: { model: null, effort: null, edits: 'accept' } });
  await say('edit');
  expect(shown().at(-1)).toBe('accept');
  expect(decide).not.toHaveBeenCalled();
  await say('edit outside');
  expect(decide).toHaveBeenCalledOnce();
});

it('never edits the files of scenes', async () => {
  codex.kill();
  await wait(() => expect(ended).not.toBeNull());
  codex = start({ chat: { model: null, effort: null, edits: 'accept' } });
  await say('edit scene');
  expect(shown().at(-1)).toBe('decline');
  expect(decide).not.toHaveBeenCalled();
  expect(JSON.stringify(calls('turn/steer')[0])).toContain('open_scene');
});

it('asks the user a question', async () => {
  const updatedInput = { answers: { 'Which color?': 'Red' } };
  decide.mockReturnValueOnce({ behavior: 'allow', updatedInput });
  await say('question');
  expect(shown()).toEqual(['{"answers":{"color":{"answers":["Red"]}}}']);
});

it('offers the tools of Easel to the program only', async () => {
  await say('tools');
  expect(items[0]).toMatchObject({ name: 'mcp__easel__get_scene', output: 'the scene' });
  expect(shown()[1]).toBe('[202,401]');
});

it('stops, and can go on afterwards', async () => {
  messages.length = 0;
  codex.send({ message: { content: 'hang' } });
  await wait(() => expect(existsSync(join(root, 'codex-calls.jsonl'))).toBe(true));
  await codex.request({ subtype: 'interrupt' });
  expect(await result()).toMatchObject({ is_error: true });
  expect(await say('hello')).toMatchObject({ is_error: false });
});

it('tells when the usage limit is reset', async () => {
  expect(await say('limited')).toMatchObject({ is_error: true, errors: ['Limit reached'] });
  expect(messages.find(({ type }) => type === 'rate_limit_event')).toEqual({
    type: 'rate_limit_event',
    rate_limit_info: { status: 'rejected', resetsAt: 4_102_444_800 },
  });
});

it('tells what is left of the plan like Claude Code', async () => {
  const { rate_limits: limits } = await codex.request({ subtype: 'get_usage' });
  expect(limits).toEqual({
    five_hour: { utilization: 20, resets_at: '2100-01-01T00:00:00.000Z' },
    seven_day: { utilization: 40, resets_at: '2103-03-04T09:46:40.000Z' },
    extra_usage: { is_enabled: false },
  });
});

it('says why it ended, why it cannot start and that a conversation is gone', async () => {
  codex.send({ message: { content: 'crash' } });
  await wait(() => expect(ended).toBe('out of luck'));
  writeFileSync(join(root, 'forgetful'), '');
  codex = start({ session: 'known' });
  await expect(codex.request({ subtype: 'initialize' })).rejects.toThrow('No conversation found');
  codex.kill();
  await wait(() => expect(ended).not.toBeNull());
  writeFileSync(join(root, 'signed-out'), '');
  codex = start();
  await expect(codex.request({ subtype: 'initialize' })).rejects.toThrow(/VS Code.*codex login/);
});

it('reads each part of a change', () => {
  const diff = '--- a\n+++ b\n@@ -1 +1 @@\n-a\n+b\n@@ -9 +9,2 @@ x\n c\n+d\n\\ No newline at end\n';
  expect(readDiff(diff)).toEqual([
    { old_string: 'a', new_string: 'b' },
    { old_string: 'c', new_string: 'c\nd' },
  ]);
});
