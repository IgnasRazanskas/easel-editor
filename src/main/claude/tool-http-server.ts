import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isRecord } from '../../shared/records';
import type { Message } from './line-process';

const PATH = '/mcp';
const MAX_REQUEST = 16 * 1024 * 1024;

/**
 * Offers the tools of Easel to a program that only knows servers of its own or web addresses. It
 * can only be reached from this computer, and only with the token, which the program gets in its
 * environment.
 */
export class ToolHttpServer {
  private readonly server: Server;

  /** @param answer Answers a JSON-RPC message of the Model Context Protocol. */
  constructor(
    private readonly token: string,
    private readonly answer: (message: Message) => Promise<Message>,
  ) {
    this.server = createServer((request, response) => {
      this.handle(request, response).catch((error: unknown) => {
        console.error('A tool of Easel could not be answered', error);
        if (response.headersSent) response.destroy();
        else response.writeHead(500).end();
      });
    });
  }

  /** @returns Its address. */
  start(): Promise<string> {
    return new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', () => {
        const { port } = this.server.address() as AddressInfo;
        resolve(`http://127.0.0.1:${port}${PATH}`);
      });
    });
  }

  close(): void {
    this.server.close();
    this.server.closeAllConnections();
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.headers.authorization !== `Bearer ${this.token}`) {
      response.writeHead(401).end();
      return;
    }
    if (request.url !== PATH) {
      response.writeHead(404).end();
      return;
    }
    // Others ask for a stream of messages, or end a session. There are neither.
    if (request.method !== 'POST') {
      response.writeHead(405, { allow: 'POST' }).end();
      return;
    }
    const message = await readMessage(request);
    if (!message) {
      response.writeHead(400).end();
      return;
    }
    // Notifications have no answer.
    if (message.id === undefined) {
      response.writeHead(202).end();
      return;
    }
    const answer = JSON.stringify(await this.answer(message));
    response.writeHead(200, { 'content-type': 'application/json' }).end(answer);
  }
}

/** Null if it is not a message. */
async function readMessage(request: IncomingMessage): Promise<Message | null> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > MAX_REQUEST) return null;
    parts.push(part);
  }
  try {
    const message: unknown = JSON.parse(Buffer.concat(parts).toString('utf8'));
    return isRecord(message) ? message : null;
  } catch {
    return null;
  }
}
