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
  type PermissionAnswer,
  type ToolResult,
} from '../../shared/claude';
import { ChatRunner, type ChatHost } from './chat';
import { ChatStore, newChat } from './chat-store';
import { ClaudeProcess, type ProcessListener } from './claude-process';
import { claudeEnvironment, findClaude, type ClaudeProgram } from './find-claude';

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
  saveProject(): void;
  find?: () => ClaudeProgram | null;
}

const SAVE_DELAY_MS = 2000;

/** The chats of the project that is open, and the programs that they run. */
export class ClaudeService implements ChatHost {
  private readonly store: ChatStore;
  private chats: Map<string, ChatRunner> | null = null;
  private models: ClaudeModel[] = [...KNOWN_MODELS];
  private hasNewModels = false;
  private readonly unsaved = new Set<ChatRunner>();
  private saveTimer: NodeJS.Timeout | undefined;
  private isDisposed = false;

  constructor(private readonly options: ClaudeServiceOptions) {
    this.store = new ChatStore(options.root);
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
    if (!this.isDisposed) this.options.saveProject();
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
