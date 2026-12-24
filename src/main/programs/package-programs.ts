import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  isRun,
  joined,
  lastOf,
  type ProgramCommand,
  type ProgramEnd,
  type ProgramOutput,
  type ProgramState,
  type ProgramUpdate,
} from '../../shared/programs';
import { findProgram, windowsCommandLine } from '../code-editor';
import { killTree } from '../kill-tree';
import { findInstalled } from './find-program';

/** How much of what a program printed is kept, in characters. */
const MAX_OUTPUT = 50_000;
/** How long to collect output before it is told, in milliseconds. */
const OUTPUT_WAIT_MS = 100;
/** How long what it printed last can take to arrive after it ended. */
const END_WAIT_MS = 1000;
/** How long a program has to end where it can refuse to, before it is made to. */
const STOP_WAIT_MS = 3000;

/**
 * The programs that packages run, in the main process: the window starts again when it is loaded
 * anew, and the code of a package with each change, and programs go on through that. They end with
 * the project.
 */
export class PackagePrograms {
  private readonly programs = new Map<string, PackageProgram>();
  private isClosed = false;

  /**
   * @param root The folder of the project.
   * @param send Tells the window what is new, a few times a second at most.
   */
  constructor(
    private readonly root: string,
    private readonly send: (update: ProgramUpdate) => void,
  ) {}

  /** Where a program is. Null if it is not on this computer. */
  find(command: string): string | null {
    const isPath = /[\\/]/.test(command);
    return isPath ? findProgram(resolve(this.root, command)) : findInstalled(command);
  }

  /**
   * Starts a program. Throws a message for the author of the package if it cannot be.
   * @param key The package, a slash and its own name for the program. One that ended is forgotten.
   */
  start(key: string, command: ProgramCommand): void {
    if (this.isClosed) throw new Error('The project is closed.');
    if (this.programs.get(key)?.isRunning) {
      const name = key.slice(key.indexOf('/') + 1);
      throw new Error(`The program "${name}" runs already. Stop it first.`);
    }
    const file = this.find(command.command);
    if (file === null) throw new Error(`There is no program ${command.command} on this computer.`);
    const folder = resolve(this.root, command.folder);
    if (!existsSync(folder) || !statSync(folder).isDirectory()) {
      throw new Error(`There is no folder ${folder} to run ${command.command} in.`);
    }
    const program = new PackageProgram(file, folder, command, (state) => {
      if (this.programs.get(key) !== program) return;
      // Whoever waits for it hears all of it now.
      if (state.end && isRun(key)) this.programs.delete(key);
      this.send({ key, ...state });
    });
    this.programs.set(key, program);
  }

  /** What is known of a program that runs or ran. Null if there is none. */
  read(key: string): ProgramState | null {
    return this.programs.get(key)?.read() ?? null;
  }

  /** Writes to the input of a program. */
  write(key: string, text: string): void {
    this.programs.get(key)?.write(text);
  }

  /** Ends a program with everything that it started. Resolves once it has ended. */
  async stop(key: string): Promise<void> {
    await this.programs.get(key)?.stop();
  }

  /** Ends and forgets programs, without telling anyone. */
  async drop(isDropped: (key: string) => boolean): Promise<void> {
    const dropped = [...this.programs].filter(([key]) => isDropped(key));
    for (const [key] of dropped) this.programs.delete(key);
    await Promise.all(dropped.map(([, program]) => program.stop()));
  }

  /** Ends all of them, and starts no other. */
  close(): Promise<void> {
    this.isClosed = true;
    return this.drop(() => true);
  }
}

class PackageProgram {
  private readonly child: ChildProcess;
  private readonly ended: Promise<void>;
  private output: ProgramOutput[] = [];
  /** What was not told yet. */
  private fresh: ProgramOutput[] = [];
  private count = 0;
  private end: ProgramEnd | null = null;
  private isStopping = false;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    file: string,
    folder: string,
    { args, env, input }: ProgramCommand,
    private readonly tell: (state: ProgramState) => void,
  ) {
    const child = start(file, args, {
      cwd: folder,
      env: { ...process.env, ...env },
      windowsHide: true,
      stdio: 'pipe',
      // So that all that it starts can be ended with it. Windows finds that out by itself.
      detached: process.platform !== 'win32',
    });
    this.child = child;
    for (const [stream, isError] of [
      [child.stdout, false],
      [child.stderr, true],
    ] as const) {
      stream?.setEncoding('utf8');
      stream?.on('data', (text: string) => this.print({ text, isError }));
    }
    // Writing to a program that has just ended is no reason to end as well.
    child.stdin?.on('error', () => undefined);
    if (input !== null) child.stdin?.end(input);
    this.ended = new Promise((resolve) => {
      const finish = (code: number | null, problem: string | null): void => {
        if (this.end) return;
        this.end = this.isStopping ? { code: null, problem: null } : { code, problem };
        this.tellFresh();
        resolve();
      };
      const exit = (code: number | null, signal: NodeJS.Signals | null): void =>
        finish(code, code === 0 ? null : `It ended with ${signal ?? `the code ${code}`}.`);
      child.on('error', (error) => finish(null, `It could not be started: ${error.message}`));
      child.on('close', exit);
      // Something that it left running can keep its output open, and with it the `close` away.
      child.on('exit', (...how) => setTimeout(() => exit(...how), END_WAIT_MS).unref());
    });
  }

  get isRunning(): boolean {
    return this.end === null;
  }

  read(): ProgramState {
    if (this.fresh.length > 0) this.tellFresh();
    const { output, count, end } = this;
    return { output, count, end };
  }

  write(text: string): void {
    if (this.isRunning) this.child.stdin?.write(text);
  }

  async stop(): Promise<void> {
    if (!this.isRunning) return;
    this.isStopping = true;
    killTree(this.child, 'SIGTERM');
    const timer = setTimeout(() => killTree(this.child, 'SIGKILL'), STOP_WAIT_MS);
    await this.ended;
    clearTimeout(timer);
  }

  private print(piece: ProgramOutput): void {
    if (this.end) return;
    this.fresh = joined([...this.fresh, piece]);
    this.timer ??= setTimeout(() => this.tellFresh(), OUTPUT_WAIT_MS);
  }

  /** Tells what is new, and keeps it. */
  private tellFresh(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const { fresh } = this;
    this.fresh = [];
    this.count += fresh.length;
    this.output = lastOf(joined([...this.output, ...fresh]), MAX_OUTPUT);
    this.tell({ output: fresh, count: this.count, end: this.end });
  }
}

/** Starts a program. Its arguments reach it as they are, and are never read as a command line. */
function start(file: string, args: readonly string[], options: SpawnOptions): ChildProcess {
  if (process.platform !== 'win32' || !/\.(?:cmd|bat)$/i.test(file)) {
    return spawn(file, args, options);
  }
  // Such a script only runs in a shell, which reads these characters also in quotes.
  const wrong = args.find((arg) => /["%\r\n]/.test(arg));
  if (wrong !== undefined) {
    throw new Error(
      `${file} is a script, which cannot get ${JSON.stringify(wrong)} because of its quotes, percent signs or line breaks.`,
    );
  }
  return spawn(windowsCommandLine(file, args), { ...options, shell: true });
}
