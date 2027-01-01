import { randomUUID } from 'node:crypto';
import { findEaselTool, findTool, isEaselTool } from '../../shared/claude-tools';
import {
  AGENT_NAMES,
  isEffort,
  PROGRAM_NAMES,
  type AgentId,
  type Chat,
  type ChatItem,
  type ChatMessage,
  type ChatOptions,
  type ChatPause,
  type ChatState,
  type ChatSummary,
  type ClaudeModel,
  type PauseAnswer,
  type PermissionAnswer,
  type PermissionRequest,
  type TokenUsage,
  type ToolItem,
  type ToolResult,
} from '../../shared/claude';
import type { PackageTool } from '../../shared/package-tools';
import { asRecord, isRecord } from '../../shared/records';
import type { AgentProcess, Message, ProcessListener } from './claude-process';
import type { StoredChat } from './chat-store';
import { answerToolServer } from './tool-server';
import { Transcript } from './transcript';
import {
  LOW_USAGE,
  nextUsageLimit,
  readPlanUsage,
  resumeTime,
  type PlanUsage,
  type UsageLimit,
} from './usage-limit';

/** How the work on a message ended. */
export type TurnResult =
  | { state: 'done' | 'stopped' }
  /** The limit is there if nothing was left of the plan of the user. */
  | { state: 'failed'; problem: string; limit: UsageLimit | null };

/** What a chat needs from the editor it is in. */
export interface ChatHost {
  /**
   * Starts the program of a chat in the folder of the project. Throws if it is not installed.
   * @param added What comes after the instructions of Easel.
   */
  start(
    options: ChatOptions,
    session: string | null,
    added: string,
    listener: ProcessListener,
  ): AgentProcess;
  /** What the packages of the project add to the instructions now. Empty if it is nothing. */
  packageInstructions(): string;
  /** What they add to the tools of Easel now. */
  packageTools(): readonly PackageTool[];
  /** Runs one of the tools of Easel. */
  callTool(name: string, input: Record<string, unknown>): Promise<ToolResult>;
  /**
   * Keeps the version of the project from before a message, which Claude gets after that. Rejects if
   * that did not work out.
   */
  starting(chat: ChatRunner, item: string, text: string): Promise<void>;
  /** Claude is done with a message, or stopped. */
  finished(chat: ChatRunner, item: string, result: TurnResult): void;
  /** The chat changed, with the items that are new or changed. */
  changed(chat: ChatRunner, items: ChatItem[], queue?: Chat['queue']): void;
  /** The program said which models there are. */
  foundModels(agent: AgentId, models: ClaudeModel[]): void;
  /** What a message tells about the editor. @param save Whether to save what is open first. */
  describe(save: boolean): Promise<Pick<ChatMessage, 'editor' | 'project'>>;
  /** Whether enough was left of the plan of the user a moment ago, so that nobody has to ask. */
  hasPlenty(agent: AgentId): boolean;
  /** What is left of it now. Null if nothing holds the user back, or it is not known. */
  foundUsage(agent: AgentId, usage: Pick<PlanUsage, 'left'> | null): void;
  /** Claude may have changed files of the project. */
  changedFiles(): void;
  /** Claude changed something without the editor, which has to save what it has open now. */
  saveProject(): void;
}

interface SendOptions {
  /** What the user wrote first, for a message that goes on with it after a limit. */
  goal?: string;
  /** For the task list, which waits for a reset of the limit itself. */
  isTask?: boolean;
  /** Whether the user chose to wait for usage before it. */
  hasWaited?: boolean;
}

interface Queued {
  id: string;
  message: ChatMessage;
  goal?: string;
}

interface Pause extends ChatPause {
  /** The message that the limit interrupted. Null if it came before the first one of the queue. */
  goal: string | null;
}

/** What the program does for one message of the user. */
interface Turn {
  /** Null if the program went on by itself, such as after a command in the background. */
  message: ChatMessage | null;
  about: SendOptions;
  /** Whether the version from before the message is kept, so that the program can start. */
  isReady: boolean;
  hasReply: boolean;
  isStopping: boolean;
  startedOver: boolean;
  /** Set while the plan of the user has nothing left. */
  limit: UsageLimit | null;
}

interface OpenRequest extends PermissionRequest {
  /** What the program suggests to allow, so that it does not have to ask again. */
  suggestions: Record<string, unknown>[];
  answer(answer: PermissionAnswer): void;
}

const TITLE_LENGTH = 60;
/** Text arrives in many small parts. They are shown together. */
const UPDATE_DELAY_MS = 40;
/** How long the program has to stop before it is ended. */
const STOP_WAIT_MS = 5000;
/** How long the program has to say what is left of the plan, before the message is sent anyway. */
const USAGE_WAIT_MS = 5000;
/** A long timer stands still while the computer sleeps, so the time is looked at again and again. */
const RESUME_CHECK_MS = 5000;
const GO_ON = 'Continue';

/** Claude would go on with what it remembers of the files. */
const WENT_BACK =
  'Since your last message, the user took all files of the project back to another version. What you changed can be gone or different now, so read files and the scene again before you build on them.';

const NO_PACKAGE_TEXT =
  'The packages of this project no longer have instructions for you, so forget those that they had.';
const NEW_PACKAGE_TEXT =
  'The instructions of packages changed. These take the place of all that you had:';

const NO_SESSION = /no conversation found/i;
/** The only command of Codex that works in a chat. */
const COMPACT = '/compact';
/** Asks the user something, which is not about a permission. */
const QUESTION_TOOL = 'AskUserQuestion';
/** Tools that leave the files of the project as they are. */
const READING_TOOLS = [
  QUESTION_TOOL,
  'BashOutput',
  'Glob',
  'Grep',
  'LS',
  'Read',
  'Skill',
  'TaskOutput',
  'TodoWrite',
  'ToolSearch',
  'WebFetch',
  'WebSearch',
];

/** One chat: what was said, and the program that goes on with it while it is in use. */
export class ChatRunner {
  private readonly transcript: Transcript;
  private readonly requests = new Map<string, OpenRequest>();
  private process: AgentProcess | null = null;
  /** The options that the program was started with, as text. */
  private startedWith = '';
  private turn: Turn | null = null;
  private readonly queue: Queued[] = [];
  /** While the program is asked what is left, before the first message of the queue. */
  private isChecking = false;
  private pause: Pause | null = null;
  private resumeTimer: NodeJS.Timeout | undefined;
  /** What packages added to the instructions of the program. */
  private added = '';
  /** The tools of packages that the program was started with. */
  private packageTools: readonly PackageTool[] = [];
  /** What the program was told about the project last. */
  private knownProject: string | null = null;
  private readonly changedItems = new Map<string, ChatItem>();
  private updateTimer: NodeJS.Timeout | undefined;
  private stopTimer: NodeJS.Timeout | undefined;

  constructor(
    readonly stored: StoredChat,
    private readonly host: ChatHost,
  ) {
    this.transcript = new Transcript(
      stored.items,
      (item) => {
        this.changedItems.set(item.id, item);
        this.updateSoon();
      },
      (name) => findTool(this.packageTools, name)?.title,
    );
  }

  get id(): string {
    return this.stored.id;
  }

  private get agent(): AgentId {
    return this.stored.options.agent;
  }

  /** Who the user talks to. */
  private get name(): string {
    return AGENT_NAMES[this.agent];
  }

  private get programName(): string {
    return PROGRAM_NAMES[this.agent];
  }

  get state(): ChatState {
    if (this.requests.size > 0) return 'waiting';
    if (this.pause) return 'idle';
    return this.turn || this.queue.length > 0 ? 'running' : 'idle';
  }

  get summary(): ChatSummary {
    const { id, title, updated, options } = this.stored;
    const pause = this.pause && {
      left: this.pause.left,
      resetsAt: this.pause.resetsAt,
      resumesAt: this.pause.resumesAt,
    };
    return { id, title, updated, options, state: this.state, pause };
  }

  get isPaused(): boolean {
    return this.pause !== null;
  }

  /** Whether it will go on by itself. */
  get isWaitingForReset(): boolean {
    return this.pause !== null && this.pause.resumesAt !== null;
  }

  get openRequests(): PermissionRequest[] {
    return [...this.requests.values()].map(({ id, tool, input, reason, canRemember }) => ({
      id,
      tool,
      input,
      ...(reason === undefined ? {} : { reason }),
      canRemember,
    }));
  }

  get snapshot(): Chat {
    return {
      ...this.summary,
      items: this.stored.items,
      requests: this.openRequests,
      queue: this.queuedMessages,
    };
  }

  private get queuedMessages(): Chat['queue'] {
    return this.queue.map(({ id, message }) => ({ id, text: message.text }));
  }

  /** Keep the selection from when the user wrote it, even if another chat is open by then. */
  enqueue(message: ChatMessage): void {
    this.queue.push({ id: randomUUID(), message });
    this.update(this.queuedMessages);
  }

  deleteQueued(id: string): void {
    const index = this.queue.findIndex((entry) => entry.id === id);
    if (index < 0) return; // It may already have started by the time the click arrives.
    this.queue.splice(index, 1);
    if (this.queue.length === 0 && this.pause?.goal === null) this.endPause();
    this.update(this.queuedMessages);
  }

  /** Changes the model and such, from the next message on. Only that all is allowed counts at once. */
  configure(options: ChatOptions): void {
    if (options.agent !== this.agent) {
      throw new Error(`This chat is with ${this.name}. Start a new one for another AI.`);
    }
    this.stored.options = options;
    if (options.edits === 'all') {
      for (const request of [...this.requests.values()]) {
        if (request.tool !== QUESTION_TOOL) request.answer({ allow: true });
      }
    }
    this.update();
  }

  /** Sends a message of the user, or asks first if little is left of the plan. */
  begin(message: ChatMessage): void {
    this.stored.title ||= titleOf(message.text);
    this.stored.updated = Date.now();
    this.queue.push({ id: randomUUID(), message });
    void this.sendNext();
  }

  send(message: ChatMessage, about: SendOptions = {}): void {
    if (this.turn) throw new Error(`${this.name} is still working on the last message.`);
    this.endPause();
    this.stored.title ||= titleOf(message.text);
    this.stored.updated = Date.now();
    this.transcript.addUser(message.text);
    this.turn = newTurn(message, about);
    this.update(this.queuedMessages);
    void this.run(this.turn);
  }

  /** Lets go of what Claude is doing. What it has done already stays. */
  stop(): void {
    if (!this.turn && this.isChecking) {
      // As if it was sent already, so that it is in the chat.
      this.isChecking = false;
      const next = this.queue.shift();
      if (!next) return this.update();
      this.send(next.message);
    }
    const { turn, process } = this;
    if (!turn || turn.isStopping) return;
    turn.isStopping = true;
    this.denyAll();
    if (!process || !turn.isReady) return this.finish();
    process.request({ subtype: 'interrupt' }).catch(() => undefined);
    this.stopTimer = setTimeout(() => process.kill(), STOP_WAIT_MS);
  }

  answer(id: string, answer: PermissionAnswer): void {
    if (answer.allow && answer.everything) {
      this.configure({ ...this.stored.options, edits: 'all' });
    }
    this.requests.get(id)?.answer(answer);
  }

  /** Ends the program if it does nothing. The next message starts it again. */
  rest(): void {
    if (this.turn || this.isChecking) return;
    const { process } = this;
    this.process = null;
    process?.close();
  }

  /** Call when the user took the project back to an earlier version. Claude is told with the next message. */
  wentBack(notice: string | null): void {
    if (this.stored.sessionId !== null) this.stored.wentBack = true;
    if (notice !== null) this.transcript.addNotice('info', notice);
    this.update();
  }

  /** Ends the program, also in the middle of something. */
  dispose(): void {
    const { process } = this;
    this.process = null;
    clearTimeout(this.stopTimer);
    this.denyAll();
    process?.kill();
    this.transcript.stopTools();
    this.turn = null;
    this.isChecking = false;
    this.endPause();
    this.queue.length = 0;
    this.update([]);
  }

  // --- Waiting for usage -------------------------------------------------------------------------

  /** What the user chose while the chat is paused. */
  answerPause(answer: PauseAnswer): void {
    const { pause } = this;
    if (!pause) return; // it went on by the time the click arrives
    if (answer === 'wait') return this.waitForReset(pause);
    if (answer === 'cancel') {
      this.endPause();
      this.queue.length = 0;
      return this.update([]);
    }
    if (pause.goal !== null) return; // nothing is left to send it with
    this.endPause();
    const next = this.queue.shift();
    if (next) this.send(next.message, next);
  }

  /**
   * Sends the first message of the queue, unless little is left of the plan of the user.
   * @param hasWaited Whether the user chose to wait, which then also counts for the next reset.
   */
  private async sendNext(hasWaited = false): Promise<void> {
    if (this.turn || this.isChecking || this.queue.length === 0) return;
    if (!this.host.hasPlenty(this.agent)) {
      this.isChecking = true;
      this.update(this.queuedMessages);
      const usage = await this.readUsage();
      if (!this.isChecking) return; // stopped in the meantime
      this.isChecking = false;
      this.host.foundUsage(this.agent, usage);
      if (this.turn) return; // the program went on by itself, and the message follows after that
      if (this.queue.length === 0) return this.update();
      if (usage && usage.left < LOW_USAGE) {
        return this.hold({ ...usage, resumesAt: null, goal: null }, hasWaited);
      }
    }
    const { message, goal } = this.queue.shift()!;
    this.send(message, { ...(goal === undefined ? {} : { goal }), hasWaited });
  }

  /** Null if it does not work out: the program says what is wrong when it gets the message. */
  private async readUsage(): Promise<PlanUsage | null> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const process = await this.ready();
      const late = new Promise<Message>((resolve) => {
        timer = setTimeout(() => resolve({}), USAGE_WAIT_MS);
      });
      // Without the last part, Claude Code would read all chats of the user for it.
      const request = process.request({ subtype: 'get_usage', skip_behaviors: true });
      return readPlanUsage(await Promise.race([request, late]));
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private hold(pause: Pause, isWaiting: boolean): void {
    this.endPause();
    this.pause = pause;
    this.rest(); // it can take hours
    if (isWaiting) this.waitForReset(pause);
    else this.update(this.queuedMessages);
  }

  private waitForReset(pause: Pause): void {
    const isOver = pause.resetsAt !== null && pause.resetsAt <= Date.now();
    pause.resumesAt = isOver ? Date.now() : resumeTime(pause.resetsAt);
    clearInterval(this.resumeTimer);
    this.resumeTimer = setInterval(() => void this.resume(pause), RESUME_CHECK_MS);
    this.update(this.queuedMessages);
    if (isOver) void this.resume(pause);
  }

  private async resume(pause: Pause): Promise<void> {
    if (pause.resumesAt === null || Date.now() < pause.resumesAt) return;
    clearInterval(this.resumeTimer);
    const { goal } = pause;
    if (goal !== null) {
      try {
        const editor = await this.host.describe(true);
        if (this.pause !== pause) return;
        this.queue.unshift({
          id: randomUUID(),
          message: { ...this.goOnWith(goal), ...editor },
          goal,
        });
      } catch (error) {
        if (this.pause !== pause) return;
        const reason = error instanceof Error ? error.message : String(error);
        this.transcript.addNotice('error', `${this.name} could not go on: ${reason}`);
        pause.resumesAt = null;
        return this.update();
      }
    }
    this.endPause();
    void this.sendNext(true);
  }

  private goOnWith(goal: string): Pick<ChatMessage, 'text' | 'note'> {
    if (this.isCommand(goal)) return { text: goal };
    const note = `The usage limit of the user stopped you before you were done with their message below. There is usage again, so go on where you stopped. Do not start over with what is done already. Their message was:\n${goal}`;
    return { text: GO_ON, note };
  }

  private endPause(): void {
    clearInterval(this.resumeTimer);
    this.pause = null;
  }

  private async run(turn: Turn): Promise<void> {
    try {
      const item = this.lastMessage;
      if (turn.message && item) {
        await this.host.starting(this, item, turn.message.text).catch((error: unknown) => {
          const reason = error instanceof Error ? error.message : String(error);
          this.transcript.addNotice(
            'info',
            `This version of the project could not be kept, so you cannot go back to it: ${reason}`,
          );
        });
      }
      if (this.turn !== turn) return;
      turn.isReady = true;
      const process = await this.ready();
      if (this.turn !== turn || turn.isStopping || !turn.message) return;
      process.send({
        type: 'user',
        message: { role: 'user', content: this.contentOf(turn.message) },
        parent_tool_use_id: null,
        session_id: this.stored.sessionId ?? '',
      });
    } catch (error) {
      if (this.turn !== turn) return;
      const { message } = error as Error;
      // Codex says so when it starts, and Claude Code when it answers.
      if (!this.startOver(message)) this.finish(message);
    }
  }

  /** The program, started with the options and packages of now. */
  private async ready(): Promise<AgentProcess> {
    const { options, sessionId } = this.stored;
    const added = this.host.packageInstructions();
    const packageTools = this.host.packageTools();
    const wanted = JSON.stringify([options, added, packageTools]);
    if (this.process?.isRunning && this.startedWith === wanted) return this.process;
    this.process?.close();
    this.process = null;
    this.knownProject = null;
    const process: AgentProcess = this.host.start(options, sessionId, added, {
      message: (message) => {
        if (this.process === process) this.receive(message);
      },
      request: (id, request) => this.handle(id, request),
      cancelled: (id) => {
        if (this.requests.delete(id)) this.update();
      },
      ended: (errors) => {
        if (this.process === process) this.ended(errors);
      },
    });
    this.process = process;
    this.startedWith = wanted;
    this.added = added;
    this.packageTools = packageTools;
    // Claude Code uses the instructions that it starts with, also for an earlier conversation.
    if (sessionId === null || this.agent === 'claude') this.toldPackages();
    try {
      const { models } = await process.request({ subtype: 'initialize' });
      const known = readModels(models);
      if (known.length > 0) this.host.foundModels(this.agent, known);
      return process;
    } catch (error) {
      // Such as when nobody is signed in. The next message tries it again.
      if (this.process === process) this.rejectProcess();
      throw error;
    }
  }

  private toldPackages(): void {
    if (this.added) this.stored.toldPackages = this.added;
    else delete this.stored.toldPackages;
  }

  /** Codex goes on with the instructions that a conversation started with, so it is told of others. */
  private packageNews(): string {
    if ((this.stored.toldPackages ?? '') === this.added) return '';
    this.toldPackages();
    return this.added ? `${NEW_PACKAGE_TEXT}\n\n${this.added}` : NO_PACKAGE_TEXT;
  }

  /** Whether it is for the program, which would not see that with something before it. */
  private isCommand(text: string): boolean {
    return this.agent === 'claude' ? text.startsWith('/') : text === COMPACT;
  }

  private contentOf({ text, note = '', editor, project }: ChatMessage): string | Message[] {
    if (this.isCommand(text)) return text;
    const parts = [note, editor];
    if (project !== this.knownProject) parts.push(project);
    this.knownProject = project;
    if (this.stored.wentBack) parts.push(WENT_BACK);
    delete this.stored.wentBack;
    parts.push(this.packageNews());
    const context = `<easel-context>\n${parts.filter(Boolean).join('\n\n')}\n</easel-context>`;
    return [
      { type: 'text', text: context },
      { type: 'text', text },
    ];
  }

  private receive(message: Message): void {
    const isOwn = typeof message.parent_tool_use_id !== 'string';
    if (message.type === 'stream_event' || message.type === 'assistant') {
      if (isOwn) this.turn ??= newTurn(null);
      if (isOwn && message.type === 'assistant' && this.turn) this.turn.hasReply = true;
    }
    if (this.turn) this.turn.limit = nextUsageLimit(this.turn.limit, message);
    const finished = this.transcript.receive(message);
    if (finished.some(({ name }) => !READING_TOOLS.includes(name) && !isEaselTool(name))) {
      this.host.changedFiles();
    }
    if (finished.some(changedWithoutEditor)) this.host.saveProject();
    switch (message.type) {
      case 'system':
        if (message.subtype === 'init') this.setSession(message.session_id);
        else if (message.subtype === 'compact_boundary') {
          const text = `${this.name} summarized the chat so far to make room.`;
          this.transcript.addNotice('info', text);
        }
        break;
      case 'assistant':
        if (message.error === 'authentication_failed') {
          this.transcript.addNotice(
            'error',
            'Claude Code is not signed in. Run "claude" in a terminal, sign in with /login, and send your message again.',
          );
        }
        break;
      case 'result':
        this.handleResult(message);
    }
  }

  private setSession(id: unknown): void {
    if (typeof id !== 'string' || id === '') return;
    this.stored.sessionId = id;
    this.updateSoon();
  }

  private handleResult(message: Message): void {
    const { turn } = this;
    const errors = Array.isArray(message.errors) ? message.errors.map(String).join('\n') : '';
    const text = typeof message.result === 'string' ? message.result : '';
    const isError = message.is_error === true || message.subtype !== 'success';
    if (isError && this.startOver(errors || text)) return;
    // Not for a conversation that is missing: its id would be missing next time as well.
    this.setSession(message.session_id);
    // Commands such as /cost have only a result.
    if (!isError && turn && !turn.hasReply && text !== '') this.transcript.addReply(text);
    const usage = readUsage(message.usage);
    if (usage) this.transcript.addUsage(usage);
    if (!isError) return this.finish();
    const isShown = this.stored.items.some(
      (item) => item.kind === 'assistant' && text !== '' && item.text === text,
    );
    const problem = errors || text || this.resultProblem(message.subtype);
    this.finish(problem, errors === '' && isShown);
  }

  private resultProblem(subtype: unknown): string {
    if (subtype === 'error_max_turns') {
      return `${this.name} reached the limit of steps for one message.`;
    }
    if (subtype === 'error_max_budget_usd') return `${this.name} reached the limit of costs.`;
    return `Something went wrong in ${this.programName}.`;
  }

  /** Goes on without the earlier conversation if the program does not have it anymore. */
  private startOver(problem: string): boolean {
    const { turn } = this;
    if (!NO_SESSION.test(problem) || !turn || turn.startedOver || turn.isStopping) return false;
    if (this.stored.sessionId === null) return false;
    turn.startedOver = true;
    this.stored.sessionId = null;
    this.rejectProcess();
    this.transcript.addNotice(
      'info',
      `${this.programName} no longer has this conversation, so ${this.name} does not remember what is above.`,
    );
    void this.run(turn);
    return true;
  }

  private rejectProcess(): void {
    const { process } = this;
    this.process = null;
    process?.close();
  }

  private ended(errors: string): void {
    this.process = null;
    if (!this.turn || this.startOver(errors)) return;
    this.finish(errors || `${this.programName} stopped unexpectedly.`);
  }

  /** @param isShown Whether the chat tells the problem already. */
  private finish(problem?: string, isShown = false): void {
    const { turn } = this;
    this.turn = null;
    clearTimeout(this.stopTimer);
    this.denyAll();
    this.transcript.stopTools();
    if (turn?.isStopping) this.transcript.addNotice('info', 'Stopped.');
    else if (problem && !isShown) this.transcript.addNotice('error', problem);
    this.stored.updated = Date.now();
    const limit = problem && turn && !turn.isStopping ? turn.limit : null;
    if (limit) this.host.foundUsage(this.agent, { left: 0 });
    const pause = turn && limit ? pauseAfter(turn, limit) : null;
    // Let history and the task list see the finished turn before adding the next user item.
    // With a queue, send both changes together so the chat never appears idle in between.
    if (pause) this.hold(pause, pause.resetsAt === null && turn?.about.hasWaited === true);
    else if (this.queue.length === 0) this.update();
    this.host.changedFiles();
    const item = this.lastMessage;
    if (item) this.host.finished(this, item, resultOf(turn, problem));
    if (pause || this.queue.length === 0) return;
    // An interrupted program can still reply to a denied request. Resume the conversation
    // in a fresh process so that late output cannot finish the next message.
    if (turn?.isStopping) this.rest();
    void this.sendNext();
  }

  /** What Claude said last. Empty if that was before the last message. */
  get lastReply(): string {
    const last = this.stored.items.findLast(({ kind }) => kind === 'user' || kind === 'assistant');
    return last?.kind === 'assistant' ? last.text : '';
  }

  /** The id of what the user wrote last. */
  private get lastMessage(): string | undefined {
    return this.stored.items.findLast(({ kind }) => kind === 'user')?.id;
  }

  /** Answers something that the program asks for. */
  private async handle(id: string, request: Message): Promise<Message> {
    switch (request.subtype) {
      case 'can_use_tool':
        return this.askToUse(id, request);
      case 'mcp_message': {
        const call = this.host.callTool.bind(this.host);
        return {
          mcp_response: await answerToolServer(asRecord(request.message), this.packageTools, call),
        };
      }
    }
    throw new Error(`Easel does not support ${String(request.subtype)}.`);
  }

  private askToUse(id: string, request: Message): Promise<Message> {
    const tool = String(request.tool_name);
    const input = asRecord(request.input);
    // They work through the editor, which refuses what would lose changes.
    if (isEaselTool(tool)) return Promise.resolve({ behavior: 'allow', updatedInput: input });
    if (this.turn?.isStopping) {
      return Promise.resolve({ behavior: 'deny', message: 'The user stopped this.' });
    }
    if (this.stored.options.edits === 'all' && tool !== QUESTION_TOOL) {
      return Promise.resolve({ behavior: 'allow', updatedInput: input });
    }
    const suggestions = Array.isArray(request.permission_suggestions)
      ? request.permission_suggestions.filter(isRecord)
      : [];
    const reason = request.decision_reason;
    return new Promise((resolve) => {
      this.requests.set(id, {
        id,
        tool,
        input,
        ...(typeof reason === 'string' && reason !== '' ? { reason } : {}),
        canRemember: suggestions.length > 0 && tool !== QUESTION_TOOL,
        suggestions,
        answer: (answer) => {
          this.requests.delete(id);
          this.update();
          resolve(responseTo(answer, input, suggestions));
        },
      });
      this.update();
    });
  }

  private denyAll(): void {
    for (const request of [...this.requests.values()]) {
      request.answer({ allow: false, message: 'The user stopped this.' });
    }
  }

  private updateSoon(): void {
    this.updateTimer ??= setTimeout(() => this.update(), UPDATE_DELAY_MS);
  }

  private update(queue?: Chat['queue']): void {
    clearTimeout(this.updateTimer);
    this.updateTimer = undefined;
    const items = [...this.changedItems.values()];
    this.changedItems.clear();
    this.host.changed(this, items, queue);
  }
}

/** The editor saves by itself after the tools of Easel that run in it. */
function changedWithoutEditor({ name, state }: ToolItem): boolean {
  if (state !== 'done') return false;
  if (isEaselTool(name)) {
    const tool = findEaselTool(name);
    return Boolean(tool?.inMain && tool.changes);
  }
  return !READING_TOOLS.includes(name);
}

/** Null if the chat does not have to wait: for the task list, and for credits that have to be bought. */
function pauseAfter({ message, about }: Turn, limit: UsageLimit): Pause | null {
  const { resetsAt, needsCredits } = limit;
  if (!message || about.isTask || (needsCredits && resetsAt === null)) return null;
  return { left: 0, resetsAt, resumesAt: null, goal: about.goal ?? message.text };
}

function newTurn(message: ChatMessage | null, about: SendOptions = {}): Turn {
  const isReady = message === null;
  return {
    message,
    about,
    isReady,
    hasReply: false,
    isStopping: false,
    startedOver: false,
    limit: null,
  };
}

function resultOf(turn: Turn | null, problem: string | undefined): TurnResult {
  if (turn?.isStopping) return { state: 'stopped' };
  if (!problem) return { state: 'done' };
  return { state: 'failed', problem, limit: turn?.limit ?? null };
}

function titleOf(text: string): string {
  const line = text.trim().split('\n')[0]!.trim();
  return line.length > TITLE_LENGTH ? `${line.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : line;
}

function responseTo(
  answer: PermissionAnswer,
  input: Record<string, unknown>,
  suggestions: Record<string, unknown>[],
): Message {
  if (!answer.allow) {
    const said = answer.message?.trim();
    const message = said
      ? `The user did not allow this, and said: ${said}`
      : 'The user did not allow this. Do not try it another way without asking.';
    return { behavior: 'deny', message };
  }
  const updatedInput = answer.answers ? { ...input, answers: answer.answers } : input;
  if (!answer.remember) return { behavior: 'allow', updatedInput };
  // The program may suggest to write them to a settings file. Easel promises only this chat.
  const updatedPermissions = suggestions.map((rule) => ({ ...rule, destination: 'session' }));
  return { behavior: 'allow', updatedInput, updatedPermissions };
}

/** Reads what an answer took. Null if that is nothing, such as for a command, or not known. */
export function readUsage(value: unknown): TokenUsage | null {
  const usage = asRecord(value);
  const count = (name: string): number => {
    const tokens = usage[name];
    return typeof tokens === 'number' && tokens > 0 ? tokens : 0;
  };
  // What is written to the cache was read for the first time too.
  const input = count('input_tokens') + count('cache_creation_input_tokens');
  const cached = count('cache_read_input_tokens');
  const output = count('output_tokens');
  return input + cached + output > 0 ? { input, cached, output } : null;
}

/** Reads the models that the program lists. Its default is the entry `default`. */
export function readModels(value: unknown): ClaudeModel[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).flatMap((entry) => {
    if (typeof entry.value !== 'string') return [];
    const { value: name, displayName, description, supportedEffortLevels: efforts } = entry;
    return {
      value: name === 'default' ? null : name,
      name: typeof displayName === 'string' ? displayName : name,
      ...(typeof description === 'string' ? { description } : {}),
      ...(Array.isArray(efforts) ? { efforts: efforts.filter(isEffort) } : {}),
    };
  });
}
