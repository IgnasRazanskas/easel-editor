// Makes the finished programs of a project's multiplayer server, like `cargo build --release`: one
// for Windows and one for Linux, and on a Mac one for macOS too.
import { spawn } from 'node:child_process';
import { basename, join } from 'node:path';
import { isRecord } from '../../shared/records';
import { killTree } from '../kill-tree';
import { findCargo, findProblem, findRustup, NEEDS_RUST, type Command } from '../play/game-server';
import { hasServer, SERVER_FOLDER } from '../projects/add-server';

/** The program of a server that Easel made. Projects can rename it, or add others. */
const PROGRAM = 'game-server';
/** How much of what Cargo says is kept, to find what went wrong. */
const MAX_ERRORS = 200_000;

export interface ServerProgram {
  /** Where Cargo made it. */
  path: string;
  /** Its name in the folder of the server, which differs between the systems. */
  name: string;
}

export interface ServerBuild {
  programs: ServerProgram[];
  /** The systems that have a program. */
  systems: string[];
  /** Why other systems have none, in messages for the user. */
  missing: string[];
}

/** What compiles a server, and on which system. */
export interface Tools {
  /** `cargo build`. Null if Rust is not installed. */
  cargo: Command | null;
  /** Installs what Rust needs for another system. Null without rustup. */
  rustup: Command | null;
  platform: NodeJS.Platform;
}

/** A system to build for. Without a triple, the one of this computer. */
interface Target {
  system: string;
  triple?: string;
  env?: NodeJS.ProcessEnv;
}

// With the C library of Microsoft in it, which not every Windows has.
const THIS_WINDOWS: Target = {
  system: 'Windows',
  env: { CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS: '-C target-feature=+crt-static' },
};
// Linked statically with the linker of Rust, so it needs nothing installed and runs on any Linux.
const LINUX: Target = {
  system: 'Linux',
  triple: 'x86_64-unknown-linux-musl',
  env: { CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER: 'rust-lld' },
};
// Links with mingw-w64, which has to be installed.
const WINDOWS: Target = { system: 'Windows', triple: 'x86_64-pc-windows-gnu' };

/**
 * Changes the release profile of Cargo: without names of functions, and optimized as one piece. It
 * still optimizes for speed, not for size.
 */
const SMALL_PROGRAM: NodeJS.ProcessEnv = {
  CARGO_PROFILE_RELEASE_STRIP: 'symbols',
  CARGO_PROFILE_RELEASE_LTO: 'fat',
  CARGO_PROFILE_RELEASE_CODEGEN_UNITS: '1',
};

/** The first is that of this computer, where mistakes in the code show up. */
function targets(platform: NodeJS.Platform): Target[] {
  if (platform === 'win32') return [THIS_WINDOWS, LINUX];
  if (platform === 'darwin') return [{ system: 'macOS' }, LINUX, WINDOWS];
  return [{ system: 'Linux' }, WINDOWS];
}

/**
 * Compiles the server of a project. Takes minutes the first time.
 * @param signal Stops it.
 * @param minify Makes the programs as small as they get without being slower. Compiles longer.
 * @param onSystem Called with each system before it is compiled for.
 * @param tools Finds what compiles it.
 * @returns The programs. Rejects with a message for the user if there is none for this computer.
 */
export async function buildServer(
  project: string,
  signal: AbortSignal,
  minify: boolean,
  onSystem: (system: string) => void = () => undefined,
  tools: () => Tools = rustTools,
): Promise<ServerBuild> {
  if (!hasServer(project)) throw new Error('This project has no multiplayer server.');
  const { cargo, rustup, platform } = tools();
  if (!cargo) throw new Error(`The server cannot be built. ${NEEDS_RUST}`);
  const folder = join(project, SERVER_FOLDER);
  const build: ServerBuild = { programs: [], systems: [], missing: [] };

  for (const { system, triple, env } of targets(platform)) {
    signal.throwIfAborted();
    onSystem(system);
    // Does nothing if it is installed. If it fails, Cargo says what is missing.
    if (triple && rustup) {
      const add = { file: rustup.file, args: [...rustup.args, 'target', 'add', triple] };
      await run(add, folder, signal).catch(() => null);
      signal.throwIfAborted();
    }
    const command = triple
      ? { file: cargo.file, args: [...cargo.args, '--target', triple] }
      : cargo;
    const { code, output, errors } = await run(command, folder, signal, {
      ...env,
      ...(minify ? SMALL_PROGRAM : {}),
    });
    signal.throwIfAborted();
    if (code !== 0) {
      if (!triple) throw new Error(`The server could not be built. ${describe(errors)}`);
      build.missing.push(`No server program for ${system}. ${whyNot(errors, triple)}`);
      continue;
    }
    const programs = findPrograms(output);
    const path =
      programs.find((each) => basename(each).replace(/\.exe$/i, '') === PROGRAM) ?? programs[0];
    if (path === undefined) throw new Error('The server could not be built: it has no program.');
    // Those of macOS and Linux would have the same name.
    const name = system === 'macOS' ? `${basename(path)}-macos` : basename(path);
    build.programs.push({ path, name });
    build.systems.push(system);
  }
  return build;
}

function run(
  { file, args }: Command,
  cwd: string,
  signal: AbortSignal,
  env: NodeJS.ProcessEnv = {},
): Promise<{ code: number | null; output: string; errors: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      cwd,
      env: {
        ...process.env,
        CARGO_TERM_COLOR: 'never',
        CARGO_TERM_PROGRESS_WHEN: 'never',
        ...env,
      },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stop = (): void => killTree(child);
    signal.addEventListener('abort', stop);
    let output = '';
    let errors = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (text: string) => (output += text));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (text: string) => (errors = (errors + text).slice(-MAX_ERRORS)));
    child.on('error', (error) => {
      signal.removeEventListener('abort', stop);
      reject(error);
    });
    child.on('close', (code) => {
      signal.removeEventListener('abort', stop);
      resolve({ code, output, errors });
    });
  });
}

/** The programs that Cargo made, from its messages: one JSON object in each line. */
function findPrograms(output: string): string[] {
  const programs: string[] = [];
  for (const line of output.split('\n')) {
    if (!line.startsWith('{')) continue;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      continue; // printed by something else
    }
    if (!isRecord(message) || message['reason'] !== 'compiler-artifact') continue;
    const { target, executable } = message;
    if (!isRecord(target) || !Array.isArray(target['kind'])) continue;
    if (target['kind'].includes('bin') && typeof executable === 'string') programs.push(executable);
  }
  return programs;
}

/** What is wrong, and where in the code if Rust says so. */
function describe(errors: string): string {
  const problem = findProblem(errors);
  const lines = errors.split(/\r?\n/).map((line) => line.trim());
  const place = lines[lines.indexOf(problem) + 1];
  return place?.startsWith('--> ') ? `${problem}\n${place}` : problem;
}

/** What to do about a system that the server could not be built for. */
function whyNot(errors: string, triple: string): string {
  if (errors.includes('target may not be installed')) {
    return `Install what Rust needs for it with: rustup target add ${triple}`;
  }
  if (errors.includes('x86_64-w64-mingw32-gcc')) {
    return 'It needs mingw-w64. Install it, then build again.';
  }
  return describe(errors);
}

function rustTools(): Tools {
  const file = findCargo();
  const rustup = findRustup();
  // The messages say where the program is, which the settings of Cargo can change.
  const args = ['build', '--release', '--message-format=json-render-diagnostics'];
  return {
    cargo: file === null ? null : { file, args },
    rustup: rustup === null ? null : { file: rustup, args: [] },
    platform: process.platform,
  };
}
