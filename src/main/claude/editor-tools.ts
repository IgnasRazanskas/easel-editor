import { randomUUID } from 'node:crypto';
import type { ClaudeToolCall, ToolResult } from '../../shared/claude';
import { CLAUDE_TOOLS, DESCRIBE_EDITOR, SAVE_AFTER_CHANGE } from '../../shared/claude-tools';
import type { PackageTool } from '../../shared/package-tools';
import { asRecord } from '../../shared/records';
import type { PackagePage } from '../projects/package-ai';
import { readDocs } from './easel-docs';
import { describeGame, type PlayedGame } from './game-messages';

/** A window that plays the game, with one or two players in it. */
export interface PlayWindow {
  /** Tells it from the others. */
  key: object;
  players: PlayedGame[];
  close(): void;
}

export interface EditorToolsHost {
  /** Asks the editor UI to run a tool. It answers with {@link EditorTools.answer}. */
  send(call: ClaudeToolCall): void;
  /** Tells the editor UI about files that changed. */
  reloadProject(): Promise<void>;
  playWindows(): PlayWindow[];
  /** Adds a multiplayer server to the project. False if it has one, which stays as it is. */
  addServer(): Promise<boolean>;
  /** The docs of the packages that may tell the AI something. */
  packagePages(): PackagePage[];
  /** The tools that packages add, which run in the editor UI. */
  packageTools(): readonly PackageTool[];
}

const DEFAULT_SECONDS = 5;
const MAX_SECONDS = 60;
/** How long a game can take to load before it is read anyway. */
const LOAD_WAIT_MS = 30_000;
const LOAD_CHECK_MS = 200;

/** Runs the tools that Easel gives to Claude, most of them in the editor UI. */
export class EditorTools {
  private readonly waiting = new Map<string, (result: ToolResult) => void>();
  /** The windows that Claude opened, which are the only ones it closes. */
  private readonly opened = new Set<object>();

  constructor(private readonly host: EditorToolsHost) {}

  async call(name: string, input: Record<string, unknown>): Promise<ToolResult> {
    switch (name) {
      case 'read_docs':
        return readDocs(input, this.host.packagePages());
      case 'play':
        return this.play(input.seconds);
      case 'read_console':
        return { text: await this.describe(this.host.playWindows()) };
      case 'stop_play':
        return { text: this.stopPlay() };
      case 'add_server':
        return this.addServer();
    }
    if (CLAUDE_TOOLS.some((tool) => tool.name === name && !tool.inMain)) {
      return this.runInEditor(name, input);
    }
    const packaged = this.host.packageTools().find((tool) => tool.name === name);
    if (!packaged) return { text: `There is no tool ${name}.`, isError: true };
    const result = await this.runInEditor(name, input);
    // It can write files with a program, which the editor does not know of.
    if (packaged.changes) await this.host.reloadProject();
    return result;
  }

  /** Call after Claude changed files without the editor UI, which then saves what it has open. */
  async saveAfterChange(): Promise<void> {
    await this.runInEditor(SAVE_AFTER_CHANGE, {});
  }

  /**
   * What a message to Claude tells about the editor and the project.
   * @param save Whether the editor saves what it has open first.
   */
  async describeEditor(save: boolean): Promise<{ editor: string; project: string }> {
    const { text, isError } = await this.runInEditor(DESCRIBE_EDITOR, { save });
    if (isError) throw new Error(text);
    const { editor, project } = asRecord(JSON.parse(text));
    return { editor: String(editor), project: String(project) };
  }

  /** Call with what the editor UI answered. */
  answer(id: string, result: ToolResult): void {
    const resolve = this.waiting.get(id);
    this.waiting.delete(id);
    resolve?.(result);
  }

  /** Call when the editor UI started over, and forgot what it was asked. */
  reset(): void {
    const text = 'The editor was reloaded or closed in the meantime.';
    for (const resolve of this.waiting.values()) resolve({ text, isError: true });
    this.waiting.clear();
  }

  private async runInEditor(name: string, input: Record<string, unknown>): Promise<ToolResult> {
    // Claude may just have written the script or material that it wants to use.
    await this.host.reloadProject();
    const id = randomUUID();
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.host.send({ id, name, input });
    });
  }

  private async addServer(): Promise<ToolResult> {
    try {
      const isNew = await this.host.addServer();
      const text = isNew
        ? 'Added server/. Its code goes in server/src/main.rs, and server.json has its settings.'
        : 'The project has a server already, in server/. Nothing was changed.';
      return { text };
    } catch (error) {
      return { text: error instanceof Error ? error.message : String(error), isError: true };
    }
  }

  private async play(seconds: unknown): Promise<ToolResult> {
    const time = typeof seconds === 'number' && seconds > 0 ? seconds : DEFAULT_SECONDS;
    this.stopPlay();
    const before = new Set(this.host.playWindows().map(({ key }) => key));
    const started = await this.runInEditor('play', {});
    if (started.isError) return started;
    const windows = this.host.playWindows().filter(({ key }) => !before.has(key));
    for (const { key } of windows) this.opened.add(key);

    const isLoaded = async (): Promise<boolean> => {
      const players = windows.flatMap((window) => window.players);
      // Not all at once with `every`, which would not wait for a page that does not answer.
      const answers = players.map(({ read }) => withinCheck(read()));
      return (await Promise.all(answers)).every(Array.isArray);
    };
    const end = Date.now() + LOAD_WAIT_MS;
    while (Date.now() < end && !(await isLoaded())) await wait(LOAD_CHECK_MS);
    await wait(Math.min(time, MAX_SECONDS) * 1000);
    const text = await this.describe(windows);
    return { text: `${text}\n\nThe Play window stays open until stop_play.` };
  }

  private async describe(windows: readonly PlayWindow[]): Promise<string> {
    const players = windows.flatMap((window) => window.players);
    if (players.length === 0) return 'No Play window is open.';
    const texts = await Promise.all(players.map(describeGame));
    if (texts.length === 1) return texts[0]!;
    return texts.map((text, i) => `Game ${i + 1}: ${text}`).join('\n\n');
  }

  private stopPlay(): string {
    const windows = this.host.playWindows().filter(({ key }) => this.opened.has(key));
    this.opened.clear();
    for (const window of windows) window.close();
    return windows.length > 0 ? 'Closed.' : 'No Play window that you opened is open.';
  }
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** What it resolves to, or null if that takes too long or fails. */
function withinCheck(value: Promise<unknown>): Promise<unknown> {
  return Promise.race([value.catch(() => null), wait(LOAD_CHECK_MS * 5).then(() => null)]);
}
