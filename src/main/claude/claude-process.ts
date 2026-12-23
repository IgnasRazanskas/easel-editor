import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { asRecord, isRecord } from '../../shared/records';
import { windowsCommandLine } from '../code-editor';
import type { ClaudeProgram } from './find-claude';

export type Message = Record<string, unknown>;

export interface ProcessOptions {
  program: ClaudeProgram;
  args: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}

export interface ProcessListener {
  /** Something about the conversation. */
  message(message: Message): void;
  /** The program asks for something and waits. Rejecting it tells the program why. */
  request(id: string, request: Message): Promise<Message>;
  /** The program does not need the answer to a request anymore. */
  cancelled(id: string): void;
  /** It ended. The text is the end of what it printed as errors. */
  ended(errors: string): void;
}

/** How long the program has to end by itself when nobody needs it anymore. */
const CLOSE_WAIT_MS = 3000;
/** How long what it printed last can take to arrive after it ended. */
const OUTPUT_WAIT_MS = 1000;
const MAX_ERRORS = 4000;

/**
 * A running Claude Code. It reads and writes one JSON message on each line, in the format of its
 * SDK (`--input-format stream-json`): what is said, and requests that either side can make and the
 * other one answers, such as whether a tool may be used.
 */
export class ClaudeProcess {
  private readonly child: ChildProcess;
  private readonly waiting = new Map<
    string,
    { resolve: (response: Message) => void; reject: (error: Error) => void }
  >();
  private rest = '';
  private errors = '';
  private hasEnded = false;

  constructor(
    { program, args, cwd, env }: ProcessOptions,
    private readonly listener: ProcessListener,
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

  /** Asks the program for something, such as to stop what it is doing. */
  request(request: Message): Promise<Message> {
    if (this.hasEnded) return Promise.reject(new Error('Claude Code has stopped.'));
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.send({ type: 'control_request', request_id: id, request });
    });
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
    const { pid } = this.child;
    if (this.hasEnded || pid === undefined) return;
    if (process.platform === 'win32') {
      const args = ['/pid', String(pid), '/T', '/F'];
      const killer = spawn('taskkill', args, { windowsHide: true, stdio: 'ignore' });
      killer.on('error', () => this.child.kill());
    } else this.child.kill();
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
      if (isRecord(message)) this.handle(message);
    }
  }

  private handle(message: Message): void {
    switch (message.type) {
      case 'control_response': {
        const response = asRecord(message.response);
        const id = String(response.request_id);
        const waiting = this.waiting.get(id);
        this.waiting.delete(id);
        if (response.subtype === 'error') waiting?.reject(new Error(String(response.error)));
        else waiting?.resolve(asRecord(response.response));
        break;
      }
      case 'control_request':
        void this.answer(String(message.request_id), asRecord(message.request));
        break;
      case 'control_cancel_request':
        this.listener.cancelled(String(message.request_id));
        break;
      case 'keep_alive':
        break;
      default:
        this.listener.message(message);
    }
  }

  private async answer(id: string, request: Message): Promise<void> {
    let response: Message;
    try {
      const result = await this.listener.request(id, request);
      response = { subtype: 'success', request_id: id, response: result };
    } catch (error) {
      response = { subtype: 'error', request_id: id, error: (error as Error).message };
    }
    this.send({ type: 'control_response', response });
  }

  private end(errors: string): void {
    if (this.hasEnded) return;
    this.hasEnded = true;
    for (const { reject } of this.waiting.values()) reject(new Error('Claude Code has stopped.'));
    this.waiting.clear();
    this.listener.ended(errors);
  }
}
