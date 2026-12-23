import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EASEL_SERVER } from '../../shared/claude-tools';
import {
  KNOWN_MODELS,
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
import { ChatRunner, type ChatHost } from './chat';
import { ChatStore, newChat } from './chat-store';
import { ClaudeProcess, type ProcessListener } from './claude-process';
import { claudeEnvironment, findClaude, type ClaudeProgram } from './find-claude';
import { ProjectHistory } from './project-history';

export interface ClaudeServiceOptions {
  /** The folder of the project. */
  root: string;
  /** A folder of Easel for the files that the program is started with. */
  folder: string;
  /** What Claude has to know about Easel. */
  instructions: string;
  home: string;
  /** Tells the editor UI. */
  send(update: ChatUpdate): void;
  callTool(name: string, input: Record<string, unknown>): Promise<ToolResult>;
  /** Looks for files that Claude changed. */
  reloadProject(): void;
  /** Has the editor save what it has open. */
  saveProject(): Promise<void>;
  /** Runs something while nothing else reads or writes the files of the project. */
  inTurn<T>(action: () => Promise<T>): Promise<T>;
  find?: () => ClaudeProgram | null;
}

const SAVE_DELAY_MS = 2000;
const MAX_PROBLEMS = 5;
const SHORT_TEXT = 60;

/** The chats of the project that is open, and the programs that they run. */
export class ClaudeService implements ChatHost {
  private readonly store: ChatStore;
  private chats: Map<string, ChatRunner> | null = null;
  private models: ClaudeModel[] = [...KNOWN_MODELS];
  private hasNewModels = false;
  private readonly unsaved = new Set<ChatRunner>();
  private saveTimer: NodeJS.Timeout | undefined;
  private isDisposed = false;
  private readonly versions: ProjectHistory;
  /** What the editor still saves. */
  private saving: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: ClaudeServiceOptions) {
    this.store = new ChatStore(options.root);
    this.versions = new ProjectHistory(options.root, (action) => options.inTurn(action));
  }

  read(): ClaudeState {
    return {
      program: this.find()?.command ?? null,
      folder: this.options.root,
      models: this.models,
      chats: [...this.runners().values()]
        .map((chat) => chat.summary)
        .sort((a, b) => b.updated - a.updated),
    };
  }

  open(id: string): Chat {
    return this.require(id).snapshot;
  }

  /** Sends a message in a chat, or in a new one if the id is null. */
  send(id: string | null, message: ChatMessage, options: ChatOptions): Chat {
    if (this.isDisposed) throw new Error('The project is no longer open');
    const chats = this.runners();
    const chat = id === null ? new ChatRunner(newChat(options), this) : this.require(id);
    if (chat.state !== 'idle') throw new Error('Claude is still working on the last message.');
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
  }

  /** The versions of the project that the user can go back to. */
  history(): Promise<History> {
    return this.versions.read();
  }

  /** Takes the files of the project back to a version. Rejects if some could not be changed. */
  async goBack(point: HistoryPoint): Promise<History> {
    const chats = [...this.runners().values()];
    if (chats.some(({ state }) => state !== 'idle')) {
      throw new Error('Claude is still working. Stop it, or wait until it is done.');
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
    for (const chat of this.chats?.values() ?? []) chat.dispose();
    this.isDisposed = true;
    this.save();
  }

  // --- What the chats ask for ------------------------------------------------------------------

  start(options: ChatOptions, session: string | null, listener: ProcessListener): ClaudeProcess {
    const program = this.find();
    if (!program) throw new Error('Claude Code was not found on this computer.');
    const { root, folder, instructions } = this.options;
    mkdirSync(folder, { recursive: true });
    const files = {
      tools: join(folder, 'tools.json'),
      instructions: join(folder, 'instructions.md'),
    };
    const servers = { [EASEL_SERVER]: { type: 'sdk', name: EASEL_SERVER } };
    writeFileSync(files.tools, JSON.stringify({ mcpServers: servers }), 'utf8');
    writeFileSync(files.instructions, instructions, 'utf8');
    const args = claudeArguments(options, session, files);
    const env = claudeEnvironment(program, { env: process.env, platform: process.platform });
    return new ClaudeProcess({ program, args, cwd: root, env }, listener);
  }

  callTool(name: string, input: Record<string, unknown>): Promise<ToolResult> {
    return this.options.callTool(name, input);
  }

  async starting(chat: ChatRunner, item: string, text: string): Promise<void> {
    if (await this.versions.begin({ chat: chat.id, item, text })) this.showHistory(chat);
  }

  finished(chat: ChatRunner, item: string): void {
    if (this.isDisposed) return;
    this.versions
      .finish(item, this.saving)
      .then((isKept) => isKept && this.showHistory(chat))
      .catch((error: unknown) => console.error('A version could not be kept', error));
  }

  changed(chat: ChatRunner, items: ChatItem[]): void {
    if (this.isDisposed || !this.runners().has(chat.id)) return;
    this.options.send({
      chat: chat.summary,
      items,
      requests: chat.openRequests,
      ...(this.hasNewModels ? { models: this.models } : {}),
    });
    this.hasNewModels = false;
    this.unsaved.add(chat);
    if (chat.state === 'idle') this.save();
    else this.saveTimer ??= setTimeout(() => this.save(), SAVE_DELAY_MS);
  }

  foundModels(models: ClaudeModel[]): void {
    this.models = models;
    this.hasNewModels = true;
  }

  changedFiles(): void {
    if (!this.isDisposed) this.options.reloadProject();
  }

  saveProject(): void {
    if (this.isDisposed) return;
    const save = this.options.saveProject().catch(console.error);
    this.saving = Promise.all([this.saving, save]);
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

  private require(id: string): ChatRunner {
    const chat = this.runners().get(id);
    if (!chat) throw new Error('This chat does not exist anymore.');
    return chat;
  }

  private find(): ClaudeProgram | null {
    if (this.options.find) return this.options.find();
    const { env, platform } = process;
    return findClaude({ env, platform, home: this.options.home });
  }
}

function shortText(text: string): string {
  const line = text.trim().split('\n')[0]!;
  return line.length > SHORT_TEXT ? `${line.slice(0, SHORT_TEXT - 1).trimEnd()}…` : line;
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
    ...(edits === 'accept' ? ['--permission-mode', 'acceptEdits'] : []),
    ...(model === null ? [] : ['--model', model]),
    ...(effort === null ? [] : ['--effort', effort]),
    ...(session === null ? [] : ['--resume', session]),
  ];
}
