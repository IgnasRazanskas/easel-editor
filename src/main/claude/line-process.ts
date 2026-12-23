import { spawn, type ChildProcess } from 'node:child_process';
import { isRecord } from '../../shared/records';
import { windowsCommandLine } from '../code-editor';
import { killTree } from '../kill-tree';
import type { AgentProgram } from './find-claude';

export type Message = Record<string, unknown>;

export interface ProcessOptions {
  program: AgentProgram;
  args: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}

export interface LineListener {
  message(message: Message): void;
  /** It ended. The text is the end of what it printed as errors. */
  ended(errors: string): void;
}

/** How long the program has to end by itself when nobody needs it anymore. */
const CLOSE_WAIT_MS = 3000;
/** How long what it printed last can take to arrive after it ended. */
const OUTPUT_WAIT_MS = 1000;
const MAX_ERRORS = 4000;

/** A program that reads and writes one JSON message on each line. */
export class LineProcess {
  private readonly child: ChildProcess;
  private rest = '';
  private errors = '';
  private hasEnded = false;

  constructor(
    { program, args, cwd, env }: ProcessOptions,
    private readonly listener: LineListener,
  ) {
    const all = [...program.args, ...args];
    const options = { cwd, env, windowsHide: true, stdio: 'pipe' } as const;
    const child = program.needsShell
      ? spawn(windowsCommandLine(program.command, all), { ...options, shell: true })
      : spawn(program.command, all, options);
    this.child = child;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (text: string) => this.read(text));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (text: string) => {
      this.errors = (this.errors + text).slice(-MAX_ERRORS);
    });
    // Writing to a program that has just ended is no reason to end as well.
    child.stdin.on('error', () => undefined);
    child.on('error', (error) => this.end(error.message));
    child.on('close', () => this.end(this.errors.trim()));
    // A command that it left running can keep its output open, and with it the `close` away.
    child.on('exit', () => setTimeout(() => this.end(this.errors.trim()), OUTPUT_WAIT_MS).unref());
  }

  get isRunning(): boolean {
    return !this.hasEnded;
  }

  send(message: Message): void {
    if (this.hasEnded) return;
    this.child.stdin?.write(`${JSON.stringify(message)}\n`);
  }

  /** Lets the program end. Only while it does nothing: it would finish what it is doing first. */
  close(): void {
    if (this.hasEnded) return;
    this.child.stdin?.end();
    const timer = setTimeout(() => this.kill(), CLOSE_WAIT_MS);
    timer.unref();
    this.child.once('close', () => clearTimeout(timer));
  }

  /** Ends the program right away, with the commands that it runs. */
  kill(): void {
    if (!this.hasEnded) killTree(this.child);
  }

  private read(text: string): void {
    // Not with `readline`, which also ends lines at characters that JSON has in its texts.
    const lines = (this.rest + text).split('\n');
    this.rest = lines.pop()!;
    for (const line of lines) {
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        continue; // something else that was printed
      }
      if (isRecord(message)) this.listener.message(message);
    }
  }

  private end(errors: string): void {
    if (this.hasEnded) return;
    this.hasEnded = true;
    this.listener.ended(errors);
  }
}
