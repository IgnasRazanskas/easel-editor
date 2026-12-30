import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EASEL_SERVER } from '../../shared/claude-tools';
import {
  AGENT_NAMES,
  AGENTS,
  DEFAULT_CHAT_OPTIONS,
  KNOWN_MODELS,
  PROGRAM_NAMES,
  type AgentId,
  type AgentState,
  type Chat,
  type ChatItem,
  type ChatMessage,
  type ChatOptions,
  type ChatUpdate,
  type ClaudeModel,
  type ClaudeState,
  type HistoryPoint,
  type PermissionAnswer,
  type ProjectHistory as History,
  type ToolResult,
} from '../../shared/claude';
import type { TaskGroup, TaskList } from '../../shared/claude-tasks';
import type { PackageTool } from '../../shared/package-tools';
import { ChatRunner, readModels, type ChatHost, type TurnResult } from './chat';
import { ChatStore, newChat } from './chat-store';
import { ClaudeProcess, type AgentProcess, type ProcessListener } from './claude-process';
import { CodexProcess, type CodexOptions } from './codex-process';
import { claudeEnvironment, findClaude, type AgentProgram } from './find-claude';
import { codexEnvironment, findCodex } from './find-codex';
import { ProjectHistory } from './project-history';
import {
  askOnce,
  PLANNER_EFFORT,
  PLANNER_INSTRUCTIONS,
  PLANNER_MODEL,
  planPrompt,
  readPlan,
  type PlanRequest,
} from './task-planner';
import { TaskRunner, type TaskHost } from './task-runner';

export interface ClaudeServiceOptions {
  /** The folder of the project. */
  root: string;
  /** A folder of Easel for the files that the program is started with. */
  folder: string;
  /** What Claude has to know about Easel. */
  instructions: string;
  /** What the packages of the project add to that now. Empty if it is nothing. */
  packageInstructions(): string;
  /** What packages add to the tools of Easel now. */
  packageTools(): readonly PackageTool[];
  home: string;
  /** Tells the editor UI. */
  send(update: ChatUpdate): void;
  callTool(name: string, input: Record<string, unknown>): Promise<ToolResult>;
  /** Looks for files that Claude changed. */
  reloadProject(): void;
  /** Has the editor save what it has open. */
  saveProject(): Promise<void>;
  /** What a message tells about the editor. @param save Whether to save what is open first. */
  describeEditor(save: boolean): Promise<Pick<ChatMessage, 'editor' | 'project'>>;
  /** Tells the editor UI that the task list changed. */
  sendTasks(list: TaskList): void;
  /** Runs something while nothing else reads or writes the files of the project. */
  inTurn<T>(action: () => Promise<T>): Promise<T>;
  find?: (agent: AgentId) => AgentProgram | null;
}

const SAVE_DELAY_MS = 2000;
/** How long a program can take to say which models there are. */
const MODELS_WAIT_MS = 30_000;
const MAX_PROBLEMS = 5;
const SHORT_TEXT = 60;

/** The chats of the project that is open, and the programs that they run. */
export class ClaudeService implements ChatHost, TaskHost {
  /** What the user wants to have made, which is done in chats of its own. */
  readonly tasks: TaskRunner;
  private readonly store: ChatStore;
  private chats: Map<string, ChatRunner> | null = null;
  private readonly models: Record<AgentId, ClaudeModel[]> = {
    claude: [...KNOWN_MODELS.claude],
    chatgpt: [...KNOWN_MODELS.chatgpt],
  };
  /** Those whose program said which models there are. */
  private readonly toldModels = new Set<AgentId>();
  /** Those whose models the editor UI does not have yet. */
  private readonly newModels = new Set<AgentId>();
  /** Ends the programs that are only asked for their models. */
  private readonly stopAsking = new Set<() => void>();
  private readonly unsaved = new Set<ChatRunner>();
  private saveTimer: NodeJS.Timeout | undefined;
  private isDisposed = false;
  private readonly versions: ProjectHistory;
  /** What the editor still saves. */
  private saving: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: ClaudeServiceOptions) {
    this.store = new ChatStore(options.root);
    this.versions = new ProjectHistory(options.root, (action) => options.inTurn(action));
    this.tasks = new TaskRunner(options.root, this);
  }

  read(): ClaudeState {
    const stateOf = (agent: AgentId): AgentState => ({
      program: this.find(agent)?.command ?? null,
      models: this.models[agent],
    });
    const agents = { claude: stateOf('claude'), chatgpt: stateOf('chatgpt') };
    this.tasks.useInstalled(AGENTS.filter((agent) => agents[agent].program !== null));
    return {
      agents,
      folder: this.options.root,
      chats: [...this.runners().values()]
        .map((chat) => chat.summary)
        .sort((a, b) => b.updated - a.updated),
      tasks: this.tasks.read(),
    };
  }

  /** The models of a program, which is started for it if it did not say so yet. */
  async readModels(agent: AgentId): Promise<ClaudeModel[]> {
    if (this.toldModels.has(agent)) return this.models[agent];
    if (this.isDisposed) throw new Error('The project is no longer open');
    const listener: ProcessListener = {
      message: () => undefined,
      request: () => Promise.reject(new Error('Nothing is done yet.')),
      cancelled: () => undefined,
      ended: () => undefined,
    };
    const options = { ...DEFAULT_CHAT_OPTIONS, agent };
    const process =
      agent === 'chatgpt'
        ? this.runCodex({ chat: options, instructions: '', isPlanner: true }, listener)
        : this.start(options, null, '', listener);
    const stop = (): void => process.kill();
    this.stopAsking.add(stop);
    const timer = setTimeout(stop, MODELS_WAIT_MS);
    try {
      const { models } = await process.request({ subtype: 'initialize' });
      const known = readModels(models);
      if (known.length > 0) this.foundModels(agent, known);
      return this.models[agent];
    } finally {
      clearTimeout(timer);
      this.stopAsking.delete(stop);
      process.close();
    }
  }

  open(id: string): Chat {
    return this.require(id).snapshot;
  }

  /** Sends a message in a chat, or in a new one if the id is null. */
  send(id: string | null, message: ChatMessage, options: ChatOptions): Chat {
    const chat = id === null ? new ChatRunner(newChat(options), this) : this.require(id);
    // Only user messages queue. The task list waits for the chat and tracks its own turn.
    if (chat.state !== 'idle' && chat.stored.options.agent === options.agent) {
      chat.enqueue(message);
      return chat.snapshot;
    }
    return this.sendIn(chat, message, options);
  }

  deleteQueued(id: string, message: string): void {
    this.require(id).deleteQueued(message);
  }

  private sendIn(chat: ChatRunner, message: ChatMessage, options: ChatOptions): Chat {
    if (this.isDisposed) throw new Error('The project is no longer open');
    const chats = this.runners();
    if (chat.state !== 'idle') {
      const name = AGENT_NAMES[chat.stored.options.agent];
      throw new Error(`${name} is still working on the last message.`);
    }
    // Each program takes a few hundred megabytes, so only chats that do something keep theirs.
    for (const other of chats.values()) if (other !== chat) other.rest();
    chats.set(chat.id, chat);
    chat.configure(options);
    chat.send(message);
    return chat.snapshot;
  }

  configure(id: string, options: ChatOptions): void {
    this.require(id).configure(options);
  }

  stop(id: string): void {
    this.require(id).stop();
  }

  answer(id: string, request: string, answer: PermissionAnswer): void {
    this.require(id).answer(request, answer);
  }

  remove(id: string): void {
    const chat = this.require(id);
    this.runners().delete(id);
    chat.dispose();
    this.unsaved.delete(chat);
    this.store.delete(id);
    this.tasks.chatRemoved(id);
  }

  /** The versions of the project that the user can go back to. */
  history(): Promise<History> {
    return this.versions.read();
  }

  /** Takes the files of the project back to a version. Rejects if some could not be changed. */
  async goBack(point: HistoryPoint): Promise<History> {
    const chats = [...this.runners().values()];
    if (this.tasks.isWorking || chats.some(({ state }) => state !== 'idle')) {
      throw new Error('A chat is still working. Stop it, or wait until it is done.');
    }
    const { entry, problems } = await this.versions.goBack(point);
    const { message } = entry;
    for (const chat of chats) {
      const isOwn = message?.chat === chat.id;
      const where = point.side === 'before' ? 'before' : 'after';
      chat.wentBack(
        isOwn ? `You took the project back to ${where} “${shortText(message.text)}”.` : null,
      );
    }
    if (problems.length > 0) {
      const shown = problems.slice(0, MAX_PROBLEMS);
      if (problems.length > shown.length)
        shown.push(`… and ${problems.length - shown.length} more`);
      throw new Error(`Some files could not be changed:\n${shown.join('\n')}`);
    }
    return this.versions.describe();
  }

  async setHistoryLimit(limit: number): Promise<History> {
    await this.versions.setLimit(limit);
    return this.versions.describe();
  }

  async clearHistory(): Promise<History> {
    await this.versions.clear();
    return this.versions.describe();
  }

  /** Ends all programs and saves the chats. */
  dispose(): void {
    if (this.isDisposed) return;
    this.tasks.dispose();
    for (const stop of this.stopAsking) stop();
    for (const chat of this.chats?.values() ?? []) chat.dispose();
    this.isDisposed = true;
    this.save();
  }

  // --- What the chats ask for ------------------------------------------------------------------

  packageInstructions(): string {
    return this.options.packageInstructions();
  }

  packageTools(): readonly PackageTool[] {
    return this.options.packageTools();
  }

  start(
    options: ChatOptions,
    session: string | null,
    added: string,
    listener: ProcessListener,
  ): AgentProcess {
    const { root, folder } = this.options;
    const instructions = this.options.instructions + (added && `\n\n${added}`);
    if (options.agent === 'chatgpt') {
      return this.runCodex({ chat: options, session, instructions }, listener);
    }
    mkdirSync(folder, { recursive: true });
    const files = {
      tools: join(folder, 'tools.json'),
      // Another project can start a chat at the same time, which has other packages.
      instructions: join(folder, added ? `instructions-${hashOf(root)}.md` : 'instructions.md'),
    };
    const servers = { [EASEL_SERVER]: { type: 'sdk', name: EASEL_SERVER } };
    writeFileSync(files.tools, JSON.stringify({ mcpServers: servers }), 'utf8');
    writeFileSync(files.instructions, instructions, 'utf8');
    return this.run(claudeArguments(options, session, files), listener);
  }

  private run(args: string[], listener: ProcessListener): AgentProcess {
    const program = this.requireProgram('claude');
    const env = claudeEnvironment(program, { env: process.env, platform: process.platform });
    return new ClaudeProcess({ program, args, cwd: this.options.root, env }, listener);
  }

  private runCodex(
    options: Pick<CodexOptions, 'chat' | 'instructions' | 'isPlanner'> & {
      session?: string | null;
    },
    listener: ProcessListener,
  ): AgentProcess {
    const program = this.requireProgram('chatgpt');
    const env = codexEnvironment(program, { env: process.env, platform: process.platform });
    const about = { program, cwd: this.options.root, env };
    return new CodexProcess({ session: null, ...options, ...about }, listener);
  }

  callTool(name: string, input: Record<string, unknown>): Promise<ToolResult> {
    return this.options.callTool(name, input);
  }

  async starting(chat: ChatRunner, item: string, text: string): Promise<void> {
    if (await this.versions.begin({ chat: chat.id, item, text })) this.showHistory(chat);
  }

  finished(chat: ChatRunner, item: string, result: TurnResult): void {
    if (this.isDisposed) return;
    this.versions
      .finish(item, this.saving)
      .then((isKept) => isKept && this.showHistory(chat))
      .catch((error: unknown) => console.error('A version could not be kept', error));
    this.tasks.chatFinished(chat.id, result, chat.lastReply);
  }

  changed(chat: ChatRunner, items: ChatItem[], queue?: Chat['queue']): void {
    if (this.isDisposed || !this.runners().has(chat.id)) return;
    this.options.send({
      chat: chat.summary,
      items,
      requests: chat.openRequests,
      ...(queue ? { queue } : {}),
      ...(this.newModels.size > 0 ? { models: this.takeNewModels() } : {}),
    });
    this.unsaved.add(chat);
    if (chat.state === 'idle') this.save();
    else this.saveTimer ??= setTimeout(() => this.save(), SAVE_DELAY_MS);
  }

  foundModels(agent: AgentId, models: ClaudeModel[]): void {
    this.models[agent] = models;
    this.toldModels.add(agent);
    this.newModels.add(agent);
  }

  private takeNewModels(): NonNullable<ChatUpdate['models']> {
    const found = [...this.newModels].map((agent) => [agent, this.models[agent]] as const);
    this.newModels.clear();
    return Object.fromEntries(found);
  }

  changedFiles(): void {
    if (!this.isDisposed) this.options.reloadProject();
  }

  saveProject(): void {
    if (this.isDisposed) return;
    const save = this.options.saveProject().catch(console.error);
    this.saving = Promise.all([this.saving, save]);
  }

  // --- What the task list asks for ---------------------------------------------------------------

  describe(save: boolean): Promise<Pick<ChatMessage, 'editor' | 'project'>> {
    return this.options.describeEditor(save);
  }

  async plan(request: Omit<PlanRequest, 'models'>, signal: AbortSignal): Promise<TaskGroup[]> {
    const { agent } = request;
    // Without them, the planner of ChatGPT would have nothing to choose from.
    const models = agent === 'chatgpt' ? await this.readModels(agent) : this.models.claude;
    const full = { ...request, models };
    const start = (listener: ProcessListener): AgentProcess => this.startPlanner(agent, listener);
    return readPlan(await askOnce(agent, start, planPrompt(full), signal), full);
  }

  private startPlanner(agent: AgentId, listener: ProcessListener): AgentProcess {
    if (agent === 'chatgpt') {
      const chat = { ...DEFAULT_CHAT_OPTIONS, agent, effort: PLANNER_EFFORT };
      return this.runCodex({ chat, instructions: PLANNER_INSTRUCTIONS, isPlanner: true }, listener);
    }
    const { folder } = this.options;
    mkdirSync(folder, { recursive: true });
    const instructions = join(folder, 'planner.md');
    writeFileSync(instructions, PLANNER_INSTRUCTIONS, 'utf8');
    return this.run(plannerArguments(instructions), listener);
  }

  sendTask(id: string | null, title: string, message: ChatMessage, options: ChatOptions): string {
    const chat = id === null ? new ChatRunner(newChat(options, title), this) : this.require(id);
    // What the user allowed in the chat itself stays allowed in it.
    const { edits } = chat.stored.options;
    return this.sendIn(chat, message, edits === 'all' ? { ...options, edits } : options).id;
  }

  hasChat(id: string): boolean {
    return this.runners().has(id);
  }

  isBusy(id: string): boolean {
    return this.require(id).state !== 'idle';
  }

  tasksChanged(list: TaskList): void {
    if (!this.isDisposed) this.options.sendTasks(list);
  }

  private showHistory(chat: ChatRunner): void {
    const show = async (): Promise<void> => {
      const history = await this.versions.describe();
      if (this.isDisposed) return;
      this.options.send({ chat: chat.summary, items: [], requests: chat.openRequests, history });
    };
    show().catch(console.error);
  }

  private save(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    for (const { stored } of this.unsaved) this.store.save(stored);
    this.unsaved.clear();
  }

  private runners(): Map<string, ChatRunner> {
    this.chats ??= new Map(this.store.list().map((chat) => [chat.id, new ChatRunner(chat, this)]));
    return this.chats;
  }

  private requireProgram(agent: AgentId): AgentProgram {
    const program = this.find(agent);
    if (!program) throw new Error(`${PROGRAM_NAMES[agent]} was not found on this computer.`);
    return program;
  }

  private require(id: string): ChatRunner {
    const chat = this.runners().get(id);
    if (!chat) throw new Error('This chat does not exist anymore.');
    return chat;
  }

  private find(agent: AgentId): AgentProgram | null {
    if (this.options.find) return this.options.find(agent);
    const { env, platform } = process;
    const computer = { env, platform, home: this.options.home };
    return agent === 'chatgpt' ? findCodex(computer) : findClaude(computer);
  }
}

function hashOf(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 12);
}

function shortText(text: string): string {
  const line = text.trim().split('\n')[0]!;
  return line.length > SHORT_TEXT ? `${line.slice(0, SHORT_TEXT - 1).trimEnd()}…` : line;
}

/**
 * What the program is started with to plan the task list. Without tools, and with short instructions
 * in place of its own, a plan is one cheap answer.
 */
export function plannerArguments(instructions: string): string[] {
  return [
    '--print',
    ...['--input-format', 'stream-json'],
    ...['--output-format', 'stream-json'],
    '--verbose', // the format needs it
    ...['--tools', ''],
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--no-session-persistence',
    ...['--system-prompt-file', instructions],
    ...['--model', PLANNER_MODEL],
    ...['--effort', PLANNER_EFFORT],
  ];
}

/** What the program is started with. */
export function claudeArguments(
  { model, effort, edits }: ChatOptions,
  session: string | null,
  files: { tools: string; instructions: string },
): string[] {
  return [
    '--print',
    ...['--input-format', 'stream-json'],
    ...['--output-format', 'stream-json'],
    '--verbose', // the format needs it
    '--include-partial-messages',
    // Asks here, through its output, instead of denying what needs a permission.
    ...['--permission-prompt-tool', 'stdio'],
    ...['--mcp-config', files.tools],
    ...['--allowedTools', `mcp__${EASEL_SERVER}`],
    // Would be lost, or lose changes that are not saved: the editor has the scene open.
    ...['--disallowedTools', 'Edit(**/*.scene.json)'],
    ...['--append-system-prompt-file', files.instructions],
    // It still asks for the rest, which the chat allows if the user allowed everything in it.
    ...(edits === 'ask' ? [] : ['--permission-mode', 'acceptEdits']),
    ...(model === null ? [] : ['--model', model]),
    ...(effort === null ? [] : ['--effort', effort]),
    ...(session === null ? [] : ['--resume', session]),
  ];
}
