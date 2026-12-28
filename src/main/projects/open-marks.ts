import { randomUUID } from 'node:crypto';
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPrivateFolder, privateFolder } from '../claude/private-folder';

/** The folder in `.easel` with an empty file for each Easel that has the project open. */
const FOLDER = 'open';
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const ANSWER_MS = 1000;
/** What connecting says when no Easel is there: it crashed, or it ran on another computer. */
const NOBODY = new Set(['ENOENT', 'ECONNREFUSED', 'ENOTSOCK']);

/**
 * Lets other running Easels on this computer know that a project is open, until the returned function
 * is called. The name of the file leads to a local address that answers only while this Easel runs, so
 * a file that is left after a crash means nothing.
 */
export async function markOpen(root: string): Promise<() => void> {
  const id = randomUUID();
  const file = join(privateFolder(root, FOLDER), id);
  let server: Server | null = null;
  const release = (): void => {
    server?.close();
    try {
      rmSync(file, { force: true });
    } catch (error) {
      console.error('Could not remove the mark of an open project', error);
    }
  };
  try {
    server = await listen(addressOf(id));
    createPrivateFolder(root, FOLDER);
    for (const other of marksOf(root)) {
      if (!(await answers(other)))
        rmSync(join(privateFolder(root, FOLDER), other), { force: true });
    }
    writeFileSync(file, '');
  } catch (error) {
    // Such as a project that cannot be written to. It opens all the same.
    console.error('Could not mark the project as open', error);
  }
  return release;
}

/** Whether an Easel that runs on this computer has the project open. */
export async function isProjectOpen(root: string): Promise<boolean> {
  return (await Promise.all(marksOf(root).map(answers))).includes(true);
}

function marksOf(root: string): string[] {
  try {
    return readdirSync(privateFolder(root, FOLDER)).filter((name) => ID.test(name));
  } catch {
    return [];
  }
}

function addressOf(id: string): string {
  return process.platform === 'win32'
    ? `\\\\.\\pipe\\easel-${id}`
    : join(tmpdir(), `easel-${id}.sock`);
}

function listen(address: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = createServer((socket) => {
      socket.on('error', () => undefined);
      socket.destroy();
    });
    server.once('error', reject);
    server.listen(address, () => {
      server.unref(); // it does not keep Easel running
      resolve(server);
    });
  });
}

function answers(id: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(addressOf(id));
    const finish = (isThere: boolean): void => {
      socket.destroy();
      resolve(isThere);
    };
    socket.setTimeout(ANSWER_MS, () => finish(true)); // it is there, but busy
    socket.once('connect', () => finish(true));
    socket.on('error', ({ code }: NodeJS.ErrnoException) => finish(!NOBODY.has(code ?? '')));
  });
}
