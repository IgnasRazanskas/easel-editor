import { spawn, type ChildProcess } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { GameServerState } from '../../shared/game-server';
import { findProgram } from '../code-editor';
import { killTree } from '../kill-tree';
import { hasServer, SERVER_FOLDER } from '../projects/add-server';

/** How to start a program. */
export interface Command {
  file: string;
  args: readonly string[];
}

/** Tells the user what to do if {@link findCargo} finds nothing. */
export const NEEDS_RUST = 'It needs Rust. Install it from rustup.rs, then try again.';

const MAX_OUTPUT = 50_000;
/** How long to collect output before it is reported, in milliseconds. */
const OUTPUT_WAIT_MS = 100;

/** Builds and runs the multiplayer server of a project, like `cargo run` in its folder. */
export class GameServer {
  private child: ChildProcess | null = null;
  /** Resolves when the program that runs has ended. */
  private ended: Promise<void> = Promise.resolve();
  private isStopping = false;
  /** While true, the program that ends is replaced by a new one. */
  private isRestarting = false;
  /** How often {@link stop} was called, which also ends a restart. */
  private stops = 0;
  /** Called once it is not starting anymore. */
  private waiting: (() => void)[] = [];
  private timer: NodeJS.Timeout | undefined;
  private state: GameServerState;

  /**
   * @param project The folder of the project.
   * @param onChange Called with the new state after every change.
   * @param command Finds what builds and runs the server. Null if Rust is not installed.
   */
  constructor(
    private readonly project: string,
    private readonly onChange: (state: GameServerState) => void,
    private readonly command: () => Command | null = cargoRun,
  ) {
    const exists = hasServer(project);
    this.state = { exists, status: 'stopped', port: null, problem: null, output: '' };
  }

  read(): GameServerState {
    return this.state;
  }

  /** Call when a server may have been added to the project, or removed from it. */
  refresh(): void {
    const exists = hasServer(this.project);
    if (exists !== this.state.exists) this.change({ exists });
  }

  /** Starts it, unless it runs. Throws a message for the user if there is nothing to start. */
  start(): void {
    if (this.child) return;
    this.refresh();
    if (!this.state.exists) throw new Error('This project has no multiplayer server.');
    const command = this.command();
    if (!command) throw new Error(NEEDS_RUST);

    const child = spawn(command.file, command.args, {
      cwd: join(this.project, SERVER_FOLDER),
      env: { ...process.env, CARGO_TERM_COLOR: 'never', CARGO_TERM_PROGRESS_WHEN: 'never' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child = child;
    this.isStopping = false;
    this.isRestarting = false;
    this.change({ status: 'starting', port: null, problem: null, output: '' });
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', (text: string) => {
        // What the one before still prints is not about the one that comes.
        if (this.child === child && !this.isRestarting) this.print(text);
      });
    }
    this.ended = new Promise((resolve) => {
      const end = (problem: string): void => {
        if (this.child !== child) return;
        this.child = null;
        // Games would take it as stopped for good.
        if (!this.isRestarting) {
          this.change({
            status: 'stopped',
            port: null,
            problem: this.isStopping ? null : problem,
          });
        }
        resolve();
      };
      child.on('error', (error) => end(error.message));
      child.on('close', () => end(findProblem(this.state.output)));
    });
  }

  /**
   * Builds and runs it anew, so it has the code and the saved files of now. Does nothing unless it
   * was started: it runs, or it ended by itself, which a change may have fixed.
   *
   * Its status is `starting` from the call on. Resolves once it is not anymore: games can connect,
   * or it ended. Rejects if it cannot be started.
   */
  async restart(): Promise<void> {
    if (!this.child && this.state.problem === null) return;
    const { stops } = this;
    this.isRestarting = true;
    this.change({ status: 'starting', port: null, problem: null, output: '' });
    await this.end();
    if (stops !== this.stops) return;
    try {
      this.start();
    } catch (error) {
      this.isRestarting = false;
      const problem = error instanceof Error ? error.message : String(error);
      this.change({ status: 'stopped', problem });
      throw error;
    }
    if (this.state.status === 'starting') {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
  }

  /** Ends it, if it runs. Resolves when its port is free again. */
  async stop(): Promise<void> {
    this.stops++;
    const wasRestarting = this.isRestarting;
    this.isRestarting = false;
    await this.end();
    // A restart can have ended the program already, and was about to start the next one.
    if (wasRestarting && !this.child) this.change({ status: 'stopped', port: null });
  }

  private async end(): Promise<void> {
    if (!this.child) return;
    this.isStopping = true;
    killTree(this.child);
    await this.ended;
  }

  private print(text: string): void {
    const output = (this.state.output + text).slice(-MAX_OUTPUT);
    this.state = { ...this.state, output };
    // What `App::run` of the server prints when games can connect.
    const port = this.state.status === 'starting' && / is open on port (\d+)/.exec(output)?.[1];
    if (port) this.change({ status: 'running', port: Number(port) });
    else this.timer ??= setTimeout(() => this.change({}), OUTPUT_WAIT_MS);
  }

  private change(changes: Partial<GameServerState>): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.state = { ...this.state, ...changes };
    this.onChange(this.state);
    if (this.state.status !== 'starting') {
      for (const resolve of this.waiting.splice(0)) resolve();
    }
  }
}

/** Finds Cargo: on the PATH, or where rustup puts it, as the PATH may be from before that. */
export function findCargo(): string | null {
  return findRustProgram('cargo');
}

/** Finds rustup, which installs what Rust needs to build for other systems. */
export function findRustup(): string | null {
  return findRustProgram('rustup');
}

function findRustProgram(name: string): string | null {
  const folder = process.env['CARGO_HOME'] ?? join(homedir(), '.cargo');
  const program = process.platform === 'win32' ? `${name}.exe` : name;
  return findProgram(name) ?? findProgram(join(folder, 'bin', program));
}

function cargoRun(): Command | null {
  const file = findCargo();
  return file === null ? null : { file, args: ['run'] };
}

/** The line that most likely says why the server ended. */
export function findProblem(output: string): string {
  // Without them Rust says this, or gets another program of this name, such as the one of Git.
  if (/linker `link\.exe` not found|link: extra operand/.test(output)) {
    return 'Rust needs the C++ tools of Microsoft on Windows. Install "Desktop development with C++" of the Visual Studio Build Tools.';
  }
  const lines = output.split(/\r?\n/).map((line) => line.trimEnd());
  // Cargo says this last before the server itself starts to print.
  const started = lines.findIndex((line) => /^\s+Running `/.test(line));
  const problem =
    started < 0
      ? lines.find((line) => /^error(\[\w+\])?:/.test(line))
      : lines
          .slice(started + 1)
          .findLast((line) => line && !/^(note:|error: process didn't exit)/.test(line));
  return problem ?? 'It ended by itself.';
}
