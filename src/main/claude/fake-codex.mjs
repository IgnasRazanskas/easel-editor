/**
 * Stands in for Codex in tests: it speaks the messages of `codex app-server`, and does what the
 * text of the user says. It keeps what it was asked in `codex-calls.jsonl` of its folder.
 */

import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const THREAD = '01a28fb5-35a0-7720-901d-c28fcb495cbf';
const write = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const waiting = new Map();
let nextId = 0;
const ask = (method, params) =>
  new Promise((resolve) => {
    const id = nextId++;
    waiting.set(id, resolve);
    write({ id, method, params: { threadId: THREAD, turnId: 'turn-1', ...params } });
  });
const notify = (method, params) => write({ method, params: { threadId: THREAD, ...params } });
const started = (item) => notify('item/started', { item });
const completed = (item) => notify('item/completed', { item });
const complete = (status = 'completed', error = null) =>
  notify('turn/completed', { turn: { id: 'turn-1', status, error } });

/** The conversation had 1000 tokens before Codex was started. */
let total = { inputTokens: 900, cachedInputTokens: 500, outputTokens: 100 };
function step(inputTokens, cachedInputTokens, outputTokens) {
  const last = { inputTokens, cachedInputTokens, outputTokens };
  total = Object.fromEntries(Object.entries(total).map(([name, n]) => [name, n + last[name]]));
  notify('thread/tokenUsage/updated', { turnId: 'turn-1', tokenUsage: { total, last } });
}

function speak(text) {
  started({ type: 'agentMessage', id: 'text-1', text: '' });
  for (const delta of [text.slice(0, 3), text.slice(3)]) {
    notify('item/agentMessage/delta', { itemId: 'text-1', delta });
  }
  completed({ type: 'agentMessage', id: 'text-1', text });
}

async function change(path, diff) {
  const changes = [{ path, kind: { type: 'update', move_path: null }, diff }];
  const item = { type: 'fileChange', id: 'change-1', changes };
  started({ ...item, status: 'inProgress' });
  const { decision } = await ask('item/fileChange/requestApproval', { itemId: item.id });
  completed({ ...item, status: decision === 'accept' ? 'completed' : 'declined' });
  return decision;
}

async function useTools({ url }) {
  const post = async (message, token = process.env.EASEL_TOOLS_TOKEN) => {
    const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(message) });
    return response.status === 200 ? response.json() : response.status;
  };
  const params = { name: 'get_scene', arguments: { object: 'x' } };
  const { result } = await post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params });
  const list = await post({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
  const packaged = list.result.tools.find(({ name }) => name.startsWith('maps_'));
  if (packaged) {
    const params = { name: packaged.name, arguments: { name: 'Oak' } };
    const { result } = await post({ jsonrpc: '2.0', id: 4, method: 'tools/call', params });
    const item = { type: 'mcpToolCall', id: 'tool-2', server: 'easel', tool: packaged.name };
    completed({ ...item, arguments: params.arguments, status: 'completed', result });
  }
  const item = { type: 'mcpToolCall', id: 'tool-1', server: 'easel', tool: 'get_scene' };
  started({ ...item, arguments: params.arguments, status: 'inProgress' });
  completed({ ...item, arguments: params.arguments, status: 'completed', result });
  return [
    await post({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, 'wrong'),
  ];
}

let servers = {};
/** Percent of the session, which a test can put in a file. */
let used = existsSync('used') ? Number(readFileSync('used', 'utf8')) : 20;
async function run(text) {
  notify('turn/started', { turn: { id: 'turn-1' } });
  const diff = '@@ -1,2 +1,2 @@\n a\n-speed = 1;\n+speed = 2;\n';
  switch (text) {
    case 'think': {
      const item = { type: 'reasoning', id: 'reason-1' };
      started({ ...item, summary: [], content: [] });
      notify('item/reasoning/summaryTextDelta', { itemId: item.id, delta: 'Hm', summaryIndex: 0 });
      completed({ ...item, summary: ['Hmm.'], content: [] });
      const plan = [
        { step: 'Look', status: 'completed' },
        { step: 'Build', status: 'inProgress' },
      ];
      notify('turn/plan/updated', { turnId: 'turn-1', explanation: null, plan });
      break;
    }
    case 'command': {
      const command = '"C:\\\\Windows\\\\powershell.exe" -Command \'npm install\'';
      const item = { type: 'commandExecution', id: 'command-1', command, commandActions: [] };
      started({ ...item, status: 'inProgress' });
      const params = { itemId: item.id, command, reason: 'Needs the network' };
      const { decision } = await ask('item/commandExecution/requestApproval', params);
      const isDone = decision.startsWith('accept');
      completed({ ...item, status: isDone ? 'completed' : 'declined', aggregatedOutput: 'ok' });
      speak(decision);
      break;
    }
    case 'read': {
      const commandActions = [{ type: 'read', command: 'cat a.txt', name: 'a.txt', path: 'a.txt' }];
      const item = { type: 'commandExecution', id: 'read-1', command: 'cat a.txt', commandActions };
      completed({ ...item, status: 'completed', aggregatedOutput: 'a' });
      break;
    }
    case 'edit':
      speak(await change('src/walk.mjs', diff));
      break;
    case 'edit outside':
      speak(await change('../walk.mjs', diff));
      break;
    case 'edit scene':
      speak(await change('public/scenes/Main.scene.json', diff));
      break;
    case 'question': {
      const options = [{ label: 'Red', description: '' }];
      const questions = [{ id: 'color', header: 'Color', question: 'Which color?', options }];
      speak(JSON.stringify(await ask('item/tool/requestUserInput', { questions })));
      break;
    }
    case 'tools':
      speak(JSON.stringify(await useTools(servers)));
      break;
    case 'count':
      step(100, 0, 10);
      step(120, 100, 5);
      break;
    case 'hang':
      return;
    case 'crash':
      process.stderr.write('out of luck');
      process.exit(3);
      break;
    case 'limited':
      used = 100;
      complete('failed', { message: 'Limit reached', codexErrorInfo: 'usageLimitExceeded' });
      return;
    default:
      speak('Hi there!');
  }
  complete();
}

const answers = {
  initialize: () => ({ userAgent: 'fake' }),
  'account/read': () => ({
    account: existsSync('signed-out') ? null : { type: 'chatgpt', planType: 'plus' },
    requiresOpenaiAuth: true,
  }),
  'account/rateLimits/read': () => ({
    rateLimits: {
      primary: { usedPercent: used, windowDurationMins: 300, resetsAt: 4102444800 },
      secondary: { usedPercent: 40, windowDurationMins: 10080, resetsAt: 4202444800 },
    },
  }),
  'model/list': () => ({
    data: [
      {
        id: 'gpt-big',
        model: 'gpt-big',
        displayName: 'GPT Big',
        description: 'For hard things',
        hidden: false,
        supportedReasoningEfforts: [
          { reasoningEffort: 'low', description: '' },
          { reasoningEffort: 'huge', description: '' },
        ],
      },
      { id: 'gpt-old', model: 'gpt-old', displayName: 'GPT Old', hidden: true },
    ],
    nextCursor: null,
  }),
  'thread/start': (params) => {
    servers = params.config?.['mcp_servers.easel'];
    return { thread: { id: THREAD } };
  },
  'thread/resume': (params) => {
    if (existsSync('forgetful')) throw new Error('no rollout found for this thread id');
    return answers['thread/start'](params);
  },
  'turn/start': ({ input }) => {
    const { text } = input.at(-1);
    if (text.includes('2. hello')) {
      const group = { id: 'A', title: 'Both', tasks: [2, 1], model: 'gpt-big', effort: 'low' };
      setTimeout(() => {
        speak(JSON.stringify({ groups: [group] }));
        complete();
      });
    } else setTimeout(() => void run(text));
    return { turn: { id: 'turn-1' } };
  },
  'turn/steer': () => ({ turnId: 'turn-1' }),
  'turn/interrupt': () => {
    setTimeout(() => complete('interrupted'));
    return {};
  },
};

createInterface({ input: process.stdin })
  .on('line', (line) => {
    const { id, method, params, result } = JSON.parse(line);
    if (method === undefined) return waiting.get(id)?.(result);
    appendFileSync('codex-calls.jsonl', `${JSON.stringify({ method, params })}\n`);
    if (id === undefined) return;
    try {
      write({ id, result: answers[method](params) });
    } catch (error) {
      write({ id, error: { code: -32600, message: error.message } });
    }
  })
  .on('close', () => process.exit(0));
