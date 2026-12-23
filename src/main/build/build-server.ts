// Makes the finished program of a project's multiplayer server, like `cargo build --release`.
import { spawn } from 'node:child_process';
import { basename, join } from 'node:path';
import { isRecord } from '../../shared/records';
import { killTree } from '../kill-tree';
import { findCargo, findProblem, NEEDS_RUST, type Command } from '../play/game-server';
import { hasServer, SERVER_FOLDER } from '../projects/add-server';

/** The program of a server that Easel made. Projects can rename it, or add others. */
const PROGRAM = 'game-server';
/** How much of what Cargo says is kept, to find what went wrong. */
const MAX_ERRORS = 200_000;

/**
 * Compiles the server of a project for this computer. Takes minutes the first time.
 * @param signal Stops it.
 * @param command Finds what compiles it. Null if Rust is not installed.
 * @returns The path of the program. Rejects with a message for the user.
 */
export async function buildServer(
  project: string,
  signal: AbortSignal,
  command: () => Command | null = cargoBuild,
): Promise<string> {
  if (!hasServer(project)) throw new Error('This project has no multiplayer server.');
  const cargo = command();
  if (!cargo) throw new Error(`The server cannot be built. ${NEEDS_RUST}`);
  signal.throwIfAborted();

  const { code, output, errors } = await run(cargo, join(project, SERVER_FOLDER), signal);
  signal.throwIfAborted();
  if (code !== 0) throw new Error(`The server could not be built. ${describe(errors)}`);
  const programs = findPrograms(output);
  const program =
    programs.find((path) => basename(path).replace(/\.exe$/i, '') === PROGRAM) ?? programs[0];
  if (program === undefined) throw new Error('The server could not be built: it has no program.');
  return program;
}

function run(
  { file, args }: Command,
  cwd: string,
  signal: AbortSignal,
): Promise<{ code: number | null; output: string; errors: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      cwd,
      env: { ...process.env, CARGO_TERM_COLOR: 'never', CARGO_TERM_PROGRESS_WHEN: 'never' },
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

function cargoBuild(): Command | null {
  const file = findCargo();
  // The messages say where the program is, which the settings of Cargo can change.
  const args = ['build', '--release', '--message-format=json-render-diagnostics'];
  return file === null ? null : { file, args };
}
