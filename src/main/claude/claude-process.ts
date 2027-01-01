import { randomUUID } from 'node:crypto';
import { asRecord } from '../../shared/records';
import { LineProcess, type Message, type ProcessOptions } from './line-process';

export type { Message, ProcessOptions } from './line-process';

/**
 * A running program that works on the project. All speak the messages of the SDK of Claude Code:
 * those of other programs are translated, as in `CodexProcess`.
 */
export interface AgentProcess {
  readonly isRunning: boolean;
  /** Tells the program something, which is a `user` message. */
  send(message: Message): void;
  /**
   * Asks the program for something: to `initialize`, to `interrupt` what it is doing, or with
   * `get_usage` what is left of the plan of the user.
   */
  request(request: Message): Promise<Message>;
  /** Lets the program end. Only while it does nothing: it would finish what it is doing first. */
  close(): void;
  /** Ends the program right away, with the commands that it runs. */
  kill(): void;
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

/**
 * A running Claude Code. It reads and writes one JSON message on each line, in the format of its
 * SDK (`--input-format stream-json`): what is said, and requests that either side can make and the
 * other one answers, such as whether a tool may be used.
 */
export class ClaudeProcess implements AgentProcess {
  private readonly program: LineProcess;
  private readonly waiting = new Map<
    string,
    { resolve: (response: Message) => void; reject: (error: Error) => void }
  >();

  constructor(
    options: ProcessOptions,
    private readonly listener: ProcessListener,
  ) {
    this.program = new LineProcess(options, {
      message: (message) => this.handle(message),
      ended: (errors) => {
        for (const { reject } of this.waiting.values()) {
          reject(new Error('Claude Code has stopped.'));
        }
        this.waiting.clear();
        this.listener.ended(errors);
      },
    });
  }

  get isRunning(): boolean {
    return this.program.isRunning;
  }

  send(message: Message): void {
    this.program.send(message);
  }

  request(request: Message): Promise<Message> {
    if (!this.isRunning) return Promise.reject(new Error('Claude Code has stopped.'));
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.send({ type: 'control_request', request_id: id, request });
    });
  }

  close(): void {
    this.program.close();
  }

  kill(): void {
    this.program.kill();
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
}
