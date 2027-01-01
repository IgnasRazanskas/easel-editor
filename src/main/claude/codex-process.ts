import { randomUUID } from 'node:crypto';
import { EASEL_SERVER } from '../../shared/claude-tools';
import type { ChatOptions } from '../../shared/claude';
import { asRecord, isRecord } from '../../shared/records';
import type { AgentProcess, ProcessListener } from './claude-process';
import {
  commandInput,
  hasFailed,
  isOrdinaryChange,
  isSceneChange,
  outputOfItem,
  readFileChanges,
  records,
  toolOfChanges,
  toolOfItem,
  type FileChange,
  type ToolUse,
} from './codex-items';
import { LineProcess, type Message, type ProcessOptions } from './line-process';
import { ToolHttpServer } from './tool-http-server';

export interface CodexOptions extends Omit<ProcessOptions, 'args'> {
  chat: Pick<ChatOptions, 'model' | 'effort' | 'edits'>;
  /** The conversation to go on with. */
  session: string | null;
  /** What it has to know, next to its own instructions. */
  instructions: string;
  /** For one answer without tools, which is not kept. */
  isPlanner?: boolean;
  /** No model picker or planning step needs the list for a commit message. */
  skipModels?: boolean;
}

type Waiting = { resolve: (result: Message) => void; reject: (error: Error) => void };

const STOPPED = 'Codex has stopped.';
const NOT_SIGNED_IN =
  'Codex is not signed in. Sign in with ChatGPT in the Codex extension for VS Code or run "codex login" in a terminal, then send your message again.';
/** Where the program finds the token for the tools of Easel. */
const TOKEN_VARIABLE = 'EASEL_TOOLS_TOKEN';
/** The tool that plays a scene waits for the game, and a server may have to be built for it. */
const TOOL_TIMEOUT_S = 900;
/** The limit of a session is for a few hours, and the other one for a week. */
const DAY_MINUTES = 24 * 60;
const METHOD_NOT_FOUND = -32601;
const MAX_MODEL_PAGES = 5;
const NO_THREAD = /not found|no rollout|does not exist|unknown thread/i;
const SCENE_REFUSED = `The editor has scenes open, so their files cannot be edited: open the scene with the tool open_scene of the server ${EASEL_SERVER}, and change it with the other tools of that server.`;

/**
 * A running Codex, which is the program for ChatGPT. It speaks JSON-RPC on its input and output
 * (`codex app-server`), which is translated here to the messages of Claude Code that the chats
 * understand: https://developers.openai.com/codex/app-server
 *
 * It asks before every command that does more than read and before every change of a file, and the
 * chat decides what to pass on to the user. So scenes are safe, whatever the user chose.
 */
export class CodexProcess implements AgentProcess {
  private readonly program: LineProcess;
  private readonly tools: ToolHttpServer | null;
  private readonly waiting = new Map<number, Waiting>();
  private nextId = 1;
  /** Resolves to the models once a message can be sent. */
  private readonly ready: Promise<Message[]>;
  /** The conversation. Empty until it is known. */
  private thread = '';
  /** What is being answered. Empty if nothing is. */
  private turn = '';
  /** Until the program took the last message. */
  private sending: Promise<void> = Promise.resolve();
  private isInterrupting = false;
  private lastText = '';
  /** The tokens of the whole conversation, now and before the message that is being answered. */
  private tokens: { now: Message; before: Message } | null = null;
  /** What changes of files are about, by the id of their item. */
  private readonly changes = new Map<string, FileChange[]>();
  /** The requests of the program that are open, with what the chat calls them. */
  private readonly asked = new Map<unknown, string>();
  /** What the user said about something that was not allowed, if it could not be passed on. */
  private unsaid: string[] = [];

  constructor(
    private readonly options: CodexOptions,
    private readonly listener: ProcessListener,
  ) {
    const token = randomUUID();
    this.tools = options.isPlanner
      ? null
      : new ToolHttpServer(token, async (message) => {
          const request = { subtype: 'mcp_message', message };
          return asRecord((await listener.request(randomUUID(), request)).mcp_response);
        });
    const env = { ...options.env, [TOKEN_VARIABLE]: token };
    this.program = new LineProcess(
      { ...options, args: ['app-server'], env },
      {
        message: (message) => this.receive(message),
        ended: (errors) => {
          this.tools?.close();
          for (const { reject } of this.waiting.values()) reject(new Error(STOPPED));
          this.waiting.clear();
          listener.ended(errors);
        },
      },
    );
    this.ready = this.start();
    // Whoever sends something is told.
    this.ready.catch(() => undefined);
  }

  get isRunning(): boolean {
    return this.program.isRunning;
  }

  async request({ subtype }: Message): Promise<Message> {
    if (subtype === 'initialize') return { models: await this.ready };
    if (subtype === 'get_usage') return { rate_limits: await this.readUsage() };
    if (subtype === 'interrupt') await this.interrupt();
    return {};
  }

  send({ message }: Message): void {
    this.isInterrupting = false;
    this.lastText = '';
    this.turn = '';
    this.sending = this.begin(asRecord(message).content);
  }

  close(): void {
    this.program.close();
  }

  kill(): void {
    this.program.kill();
  }

  // --- Starting ----------------------------------------------------------------------------------

  private async start(): Promise<Message[]> {
    const clientInfo = { name: 'easel_editor', title: 'Easel', version: '1.0.0' };
    await this.call('initialize', { clientInfo });
    this.program.send({ method: 'initialized' });
    const { account, requiresOpenaiAuth } = await this.call('account/read', {
      refreshToken: false,
    });
    if (requiresOpenaiAuth === true && !account) throw new Error(NOT_SIGNED_IN);
    const models = this.options.skipModels ? [] : await this.readModels();
    await this.openThread();
    return models;
  }

  private async openThread(): Promise<void> {
    const { chat, session, instructions, cwd, isPlanner = false } = this.options;
    const params = {
      cwd,
      ...(chat.model === null ? {} : { model: chat.model }),
      // `untrusted` asks before all but commands that are known to only read.
      approvalPolicy: isPlanner ? 'never' : 'untrusted',
      sandbox: !isPlanner && chat.edits !== 'ask' ? 'workspace-write' : 'read-only',
      developerInstructions: instructions,
      ...(this.tools ? { config: await this.configure(this.tools) } : {}),
    };
    if (session === null) {
      const about = isPlanner ? { ephemeral: true } : {};
      const { thread } = await this.call('thread/start', { ...params, ...about });
      this.thread = String(asRecord(thread).id);
      return;
    }
    try {
      const { thread } = await this.call('thread/resume', { ...params, threadId: session });
      this.thread = String(asRecord(thread).id);
    } catch (error) {
      const { message } = error as Error;
      // The chat knows from these words that it has to start over.
      throw new Error(NO_THREAD.test(message) ? `No conversation found: ${message}` : message, {
        cause: error,
      });
    }
  }

  /** Settings that count only here, before those of the user. */
  private async configure(tools: ToolHttpServer): Promise<Message> {
    return {
      [`mcp_servers.${EASEL_SERVER}`]: {
        url: await tools.start(),
        bearer_token_env_var: TOKEN_VARIABLE,
        tool_timeout_sec: TOOL_TIMEOUT_S,
        default_tools_approval_mode: 'approve',
      },
      // Not another model: the panel promises that the user is asked.
      approvals_reviewer: 'user',
      // The rules of a project count for both, unless it has an AGENTS.md.
      project_doc_fallback_filenames: ['CLAUDE.md'],
    };
  }

  /** The models, the way that Claude Code lists them. */
  private async readModels(): Promise<Message[]> {
    const found: Message[] = [];
    let cursor: unknown = null;
    for (let page = 0; page < MAX_MODEL_PAGES; page++) {
      const { data, nextCursor } = await this.call('model/list', cursor === null ? {} : { cursor });
      found.push(...records(data));
      if (typeof nextCursor !== 'string') break;
      cursor = nextCursor;
    }
    const shown = found.filter(({ hidden }) => hidden !== true);
    if (shown.length === 0) return [];
    return [
      { value: 'default', displayName: 'Default model' },
      ...shown.map((entry) => ({
        value: entry.model ?? entry.id,
        displayName: entry.displayName,
        description: entry.description,
        ...(Array.isArray(entry.supportedReasoningEfforts)
          ? { supportedEffortLevels: records(entry.supportedReasoningEfforts).map(effortOf) }
          : {}),
      })),
    ];
  }

  // --- Messages of the user ----------------------------------------------------------------------

  private async begin(content: unknown): Promise<void> {
    try {
      await this.ready;
      const threadId = this.thread;
      this.listener.message({ type: 'system', subtype: 'init', session_id: threadId });
      if (content === '/compact') {
        await this.call('thread/compact/start', { threadId });
        return;
      }
      const parts = typeof content === 'string' ? [{ text: content }] : records(content);
      const texts = [...this.unsaid, ...parts.map(({ text }) => text)];
      const input = texts.map((text) => ({ type: 'text', text }));
      this.unsaid = [];
      const { effort } = this.options.chat;
      const about = effort === null ? {} : { effort };
      const { turn } = await this.call('turn/start', { threadId, input, ...about });
      this.turn ||= String(asRecord(turn).id);
    } catch (error) {
      // What ended the program is told when that is known.
      if (this.isRunning) this.finish((error as Error).message);
    }
  }

  private async interrupt(): Promise<void> {
    this.isInterrupting = true;
    await this.sending;
    if (this.turn === '') return;
    await this.call('turn/interrupt', { threadId: this.thread, turnId: this.turn });
  }

  /** @param problem Null if the message was answered. */
  private finish(problem: string | null): void {
    this.turn = '';
    this.changes.clear();
    const usage = this.takeUsage();
    this.listener.message({
      type: 'result',
      session_id: this.thread,
      ...(usage ? { usage } : {}),
      ...(problem === null
        ? { subtype: 'success', is_error: false, result: this.lastText }
        : { subtype: 'error_during_execution', is_error: true, errors: [problem] }),
    });
  }

  /** What the message took, the way that Claude Code tells it: without the cache in the input. */
  private takeUsage(): Message | null {
    if (!this.tokens) return null;
    const { now, before } = this.tokens;
    this.tokens = { now, before: now };
    const used = (name: string): number => Number(now[name] ?? 0) - Number(before[name] ?? 0);
    const cached = used('cachedInputTokens');
    return {
      input_tokens: used('inputTokens') - cached,
      cache_read_input_tokens: cached,
      output_tokens: used('outputTokens'),
    };
  }

  /** Codex counts the whole conversation, also what was said before it was started this time. */
  private countTokens({ total, last }: Message): void {
    const now = asRecord(total);
    if (this.tokens) {
      this.tokens.now = now;
      return;
    }
    // The first count in an answer has one step of it. One before that has none.
    const step = this.turn === '' ? {} : asRecord(last);
    const before = Object.entries(now).map(([name, n]) => [
      name,
      Number(n) - Number(step[name] ?? 0),
    ]);
    this.tokens = { now, before: Object.fromEntries(before) as Message };
  }

  // --- What the program says ---------------------------------------------------------------------

  /** Asks the program for something, and resolves to the result. */
  private call(method: string, params?: Message): Promise<Message> {
    if (!this.isRunning) return Promise.reject(new Error(STOPPED));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.program.send({ id, method, ...(params ? { params } : {}) });
    });
  }

  private receive(message: Message): void {
    const { id, method } = message;
    const params = asRecord(message.params);
    if (typeof method === 'string') {
      if (id === undefined) this.notice(method, params);
      else void this.answer(id, method, params);
      return;
    }
    const waiting = this.waiting.get(Number(id));
    this.waiting.delete(Number(id));
    if (isRecord(message.error)) waiting?.reject(new Error(String(message.error.message)));
    else waiting?.resolve(asRecord(message.result));
  }

  private notice(method: string, params: Message): void {
    const item = asRecord(params.item);
    // Also of a subagent, which asks before it changes them.
    if (method === 'item/started' && item.type === 'fileChange') {
      this.changes.set(String(item.id), readFileChanges(item.changes));
    }
    if (method === 'serverRequest/resolved') {
      const asked = this.asked.get(params.requestId);
      if (asked !== undefined) this.listener.cancelled(asked);
      return;
    }
    // What a subagent does is a part of what started it, which is shown already.
    if (params.threadId !== this.thread) return;
    switch (method) {
      case 'turn/started':
        this.turn = String(asRecord(params.turn).id);
        break;
      case 'item/started':
        this.showStart(item);
        break;
      case 'item/completed':
        this.showEnd(item);
        break;
      case 'item/agentMessage/delta':
        this.addText(params.itemId, { type: 'text_delta', text: params.delta });
        break;
      case 'item/reasoning/summaryTextDelta':
        this.addText(params.itemId, { thinking: params.delta });
        break;
      case 'item/reasoning/summaryPartAdded':
        if (Number(params.summaryIndex) > 0) this.addText(params.itemId, { thinking: '\n\n' });
        break;
      case 'turn/plan/updated':
        this.showPlan(params);
        break;
      case 'thread/tokenUsage/updated':
        this.countTokens(asRecord(params.tokenUsage));
        break;
      case 'turn/completed':
        void this.turnCompleted(asRecord(params.turn));
    }
  }

  private stream(event: Message): void {
    this.listener.message({ type: 'stream_event', event });
  }

  private addText(index: unknown, delta: Message): void {
    this.stream({ type: 'content_block_delta', index, delta });
  }

  private say(block: Message): void {
    this.listener.message({ type: 'assistant', message: { content: [block] } });
  }

  private showUse(id: string, { name, input }: ToolUse): void {
    this.say({ type: 'tool_use', id, name, input });
  }

  private showResult(id: string, content: unknown, isError: boolean): void {
    const block = { type: 'tool_result', tool_use_id: id, content, is_error: isError };
    this.listener.message({ type: 'user', message: { content: [block] } });
  }

  private showStart(item: Message): void {
    const id = String(item.id);
    if (item.type === 'agentMessage' || item.type === 'reasoning') {
      const type = item.type === 'reasoning' ? 'thinking' : 'text';
      this.stream({ type: 'content_block_start', index: id, content_block: { type } });
      return;
    }
    for (const [use, tool] of toolsOf(item)) this.showUse(use, tool);
  }

  private showEnd(item: Message): void {
    const id = String(item.id);
    switch (item.type) {
      case 'agentMessage':
        this.stream({ type: 'content_block_stop', index: id });
        this.lastText = String(item.text);
        this.say({ type: 'text', text: item.text });
        return;
      case 'reasoning': {
        this.stream({ type: 'content_block_stop', index: id });
        const parts = [item.summary, item.content].find((p) => Array.isArray(p) && p.length > 0);
        if (Array.isArray(parts)) this.say({ type: 'thinking', thinking: parts.join('\n\n') });
        return;
      }
      case 'contextCompaction':
        this.listener.message({ type: 'system', subtype: 'compact_boundary' });
        return;
    }
    for (const [use, tool] of toolsOf(item)) {
      this.showUse(use, tool); // more can be known about it now
      this.showResult(use, outputOfItem(item), hasFailed(item));
    }
  }

  private showPlan({ turnId, plan }: Message): void {
    const todos = records(plan).map(({ step, status }) => ({
      content: step,
      status: status === 'inProgress' ? 'in_progress' : status,
    }));
    const id = `plan-${String(turnId)}`;
    this.showUse(id, { name: 'TodoWrite', input: { todos } });
    this.showResult(id, '', false);
  }

  private async turnCompleted({ status, error }: Message): Promise<void> {
    if (status === 'completed') return this.finish(null);
    const { message, codexErrorInfo } = asRecord(error);
    if (/^usageLimitExceeded$/i.test(String(codexErrorInfo))) {
      this.listener.message({ type: 'rate_limit_event', rate_limit_info: await this.readLimit() });
    }
    if (typeof message === 'string' && message !== '') return this.finish(message);
    const isStopped = status === 'interrupted';
    this.finish(isStopped ? 'Codex was stopped.' : 'Something went wrong in Codex.');
  }

  /** When something is left again, the way that Claude Code tells it. */
  private async readLimit(): Promise<Message> {
    const limit: Message = { status: 'rejected' };
    try {
      const { rateLimits } = await this.call('account/rateLimits/read');
      const { primary, secondary } = asRecord(rateLimits);
      const windows = [primary, secondary].filter(isRecord);
      // Without a plan there is only what was paid for.
      if (windows.length === 0) return { ...limit, errorCode: 'credits_required' };
      const times = windows
        .filter(({ usedPercent }) => Number(usedPercent) >= 100)
        .map(({ resetsAt }) => Number(resetsAt));
      return { ...limit, resetsAt: Math.max(0, ...times.filter(Number.isFinite)) };
    } catch {
      return limit; // it is tried again after a while
    }
  }

  /** What is left of the plan, the way that Claude Code tells it. */
  private async readUsage(): Promise<Message> {
    await this.ready;
    const limits = asRecord((await this.call('account/rateLimits/read')).rateLimits);
    const windows = [limits.primary, limits.secondary].filter(isRecord);
    const isSession = ({ windowDurationMins: minutes }: Message): boolean =>
      typeof minutes === 'number' && minutes < DAY_MINUTES;
    const { hasCredits, unlimited } = asRecord(limits.credits);
    return {
      five_hour: usageOf(windows.find(isSession)),
      seven_day: usageOf(windows.find((entry) => !isSession(entry))),
      extra_usage: { is_enabled: hasCredits === true || unlimited === true },
    };
  }

  // --- What the program asks for -----------------------------------------------------------------

  private async answer(id: unknown, method: string, params: Message): Promise<void> {
    const asked = randomUUID();
    this.asked.set(id, asked);
    let answer: Message;
    try {
      answer = { result: await this.decide(asked, method, params) };
    } catch (error) {
      answer = { error: { code: METHOD_NOT_FOUND, message: (error as Error).message } };
    }
    this.asked.delete(id);
    this.program.send({ id, ...answer });
  }

  private async decide(id: string, method: string, params: Message): Promise<Message> {
    switch (method) {
      case 'item/commandExecution/requestApproval':
        return this.askForCommand(id, params);
      case 'item/fileChange/requestApproval':
        return this.askForChange(id, params);
      case 'item/permissions/requestApproval': {
        const { permissions = {} } = params;
        const tool = { name: 'RequestPermissions', input: { permissions } };
        const { decision } = await this.askUser(id, tool, params.reason, true);
        if (decision === 'accept') return { scope: 'turn', permissions };
        if (decision === 'acceptForSession') return { scope: 'session', permissions };
        return { scope: 'turn', permissions: {} };
      }
      case 'item/tool/requestUserInput':
        return this.askQuestions(id, params);
      case 'mcpServer/elicitation/request':
        return this.askForServer(id, params);
    }
    throw new Error(`Easel does not support ${method}.`);
  }

  private askForCommand(id: string, params: Message): Promise<Message> {
    const { command, availableDecisions, networkApprovalContext } = params;
    const network = isRecord(networkApprovalContext) ? networkApprovalContext : null;
    const tool =
      network && typeof network.host === 'string'
        ? { name: 'WebFetch', input: { url: `${String(network.protocol)}://${network.host}` } }
        : { name: 'Bash', input: commandInput(typeof command === 'string' ? command : '') };
    const canRemember =
      !Array.isArray(availableDecisions) || availableDecisions.includes('acceptForSession');
    return this.askUser(id, tool, params.reason, canRemember);
  }

  private async askForChange(id: string, params: Message): Promise<Message> {
    const changes = this.changes.get(String(params.itemId)) ?? [];
    if (changes.some(isSceneChange)) return { decision: this.refuse(SCENE_REFUSED) };
    const { cwd, chat } = this.options;
    const isOrdinary = changes.length > 0 && changes.every((c) => isOrdinaryChange(c, cwd));
    if (chat.edits !== 'ask' && isOrdinary) return { decision: 'accept' };
    // Allowed for the chat, a scene could be changed in it later without asking here.
    return this.askUser(id, toolOfChanges(changes), params.reason, false);
  }

  /** Has the user allow something, with the answers that commands and changes of files get. */
  private async askUser(
    id: string,
    { name, input }: ToolUse,
    reason: unknown,
    canRemember: boolean,
  ): Promise<{ decision: 'accept' | 'acceptForSession' | 'decline' | 'cancel' }> {
    const answer = await this.listener.request(id, {
      subtype: 'can_use_tool',
      tool_name: name,
      input,
      decision_reason: reason,
      permission_suggestions: canRemember ? [{ type: 'session' }] : [],
    });
    if (answer.behavior !== 'allow') return { decision: this.refuse(String(answer.message)) };
    return { decision: answer.updatedPermissions ? 'acceptForSession' : 'accept' };
  }

  /** The program can only be told no, so the reason follows as a message. */
  private refuse(reason: string): 'decline' | 'cancel' {
    if (this.isInterrupting) return 'cancel';
    this.call('turn/steer', {
      threadId: this.thread,
      input: [{ type: 'text', text: reason }],
      expectedTurnId: this.turn,
    }).catch(() => this.unsaid.push(reason));
    return 'decline';
  }

  private async askQuestions(id: string, params: Message): Promise<Message> {
    const questions = records(params.questions);
    const { behavior, updatedInput, message } = await this.listener.request(id, {
      subtype: 'can_use_tool',
      tool_name: 'AskUserQuestion',
      input: { questions: questions.map((question) => ({ ...question, multiSelect: false })) },
    });
    const given = asRecord(asRecord(updatedInput).answers);
    if (behavior !== 'allow') this.refuse(String(message));
    const answers = questions.flatMap(({ id, question }) => {
      const answer = given[String(question)];
      return typeof answer === 'string' ? [[String(id), { answers: [answer] }]] : [];
    });
    return { answers: Object.fromEntries(answers) as Message };
  }

  /** A server with tools wants something of the user, such as that a tool may be used. */
  private async askForServer(id: string, params: Message): Promise<Message> {
    const { serverName, message, requestedSchema } = params;
    // They work through the editor, which refuses what would lose changes.
    if (serverName === EASEL_SERVER) return { action: 'accept', content: {} };
    const fields = asRecord(asRecord(requestedSchema).properties);
    if (params.mode === 'url' || Object.keys(fields).length > 0) {
      return { action: 'decline', content: null }; // there is no form for it
    }
    const tool = { name: 'UseServer', input: { server: serverName, description: message } };
    const { decision } = await this.askUser(id, tool, undefined, false);
    if (decision === 'accept') return { action: 'accept', content: {} };
    return { action: decision, content: null };
  }
}

const effortOf = (entry: Message): unknown => entry.reasoningEffort;

function usageOf(entry: Message | undefined): Message | null {
  if (!entry || typeof entry.resetsAt !== 'number') return null;
  const reset = new Date(entry.resetsAt * 1000).toISOString();
  return { utilization: entry.usedPercent, resets_at: reset };
}

/** The tools that an item is shown as, with an id for each. */
function toolsOf(item: Message): [string, ToolUse][] {
  const id = String(item.id);
  if (item.type === 'fileChange') {
    return readFileChanges(item.changes).map(({ tool }, i) => [`${id}:${i}`, tool]);
  }
  const tool = toolOfItem(item);
  return tool ? [[id, tool]] : [];
}
