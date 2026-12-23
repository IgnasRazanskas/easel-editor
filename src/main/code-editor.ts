import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { posix, win32 } from 'node:path';
import { knownCodeEditor } from '../shared/settings';
import { focusCodeEditor } from './code-editor-focus';
import { readPreferences } from './preferences';

/** How long the editor has to say that it did not start, before it counts as started. */
const START_WAIT_MS = 3000;

/**
 * The command that starts the code editor the user prefers. A name from `KNOWN_CODE_EDITORS`
 * stands for its command; any other text is a command or the path of a program, used as it is.
 * @param preferences What was read from the preferences file, which can be anything.
 */
export function codeEditorCommand(preferences: unknown): string {
  const chosen = (preferences as { codeEditor?: unknown } | null | undefined)?.codeEditor;
  const typed = typeof chosen === 'string' ? chosen.trim() : '';
  const text = typed.replace(/^"(.*)"$/, '$1').trim(); // a path may be quoted, as in a shell
  return knownCodeEditor(text)?.command ?? text;
}

/**
 * Where a command would be found when it is run: the program itself if it is a path, or else the
 * first match in a folder of the PATH. Null if there is none, so the editor cannot be started.
 */
export function findProgram(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | null {
  const path = platform === 'win32' ? win32 : posix;
  if (command === '') return null;
  if (path.isAbsolute(command) || /[\\/]/.test(command)) {
    return isFile(command) ? path.resolve(command) : null;
  }
  // Windows finds `code` as `code.cmd`, by the extensions of PATHEXT. It does not run the `code`
  // without one next to it, which is for WSL.
  const extensions =
    platform === 'win32' && path.extname(command) === ''
      ? (env['PATHEXT'] ?? '.COM;.EXE;.BAT;.CMD').toLowerCase().split(';').filter(Boolean)
      : [''];
  const folders = (env['PATH'] ?? env['Path'] ?? '').split(path.delimiter).filter(Boolean);
  for (const folder of folders) {
    for (const extension of extensions) {
      const file = path.join(folder.replace(/^"(.*)"$/, '$1'), command + extension);
      if (isFile(file)) return file;
    }
  }
  return null;
}

/** A place in a file. Lines and columns start at 1. */
export interface FilePlace {
  line: number;
  column: number;
}

/** How to name a place in a file to the editors whose way is known. Others get just the file. */
const PLACE_ARGUMENTS: Readonly<Record<string, (file: string, place: FilePlace) => string[]>> = {
  code: goto,
  'code-insiders': goto,
  codium: goto,
  cursor: goto,
  windsurf: goto,
  zed: (file, place) => [withPlace(file, place)],
  subl: (file, place) => [withPlace(file, place)],
  sublime_text: (file, place) => [withPlace(file, place)],
  webstorm: jetBrains,
  webstorm64: jetBrains,
};

function goto(file: string, place: FilePlace): string[] {
  return ['--goto', withPlace(file, place)];
}

function jetBrains(file: string, { line, column }: FilePlace): string[] {
  return ['--line', String(line), '--column', String(column), file];
}

function withPlace(file: string, { line, column }: FilePlace): string {
  return `${file}:${line}:${column}`;
}

/**
 * What to start the editor with: the project, so it is the workspace, and the file to show.
 * @param place Where in the file to put the cursor, if the editor can be told.
 */
export function codeEditorArguments(
  command: string,
  project: string,
  file?: string,
  place?: FilePlace,
): string[] {
  if (file === undefined || file === project || !isFile(file)) return [project];
  const name = win32
    .basename(command)
    .replace(/\.(exe|cmd|bat|com)$/i, '')
    .toLowerCase();
  if (!place || !Object.hasOwn(PLACE_ARGUMENTS, name)) return [project, file];
  return [project, ...PLACE_ARGUMENTS[name]!(file, place)];
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** The one line that `cmd.exe` runs, with each part in quotes so spaces in paths are no problem. */
export function windowsCommandLine(command: string, args: readonly string[]): string {
  for (const part of [command, ...args]) {
    // No file can have one, and it would end the quotes.
    if (part.includes('"')) throw new Error(`${part} cannot be opened: it has a quote in it.`);
  }
  return [command, ...args].map((part) => `"${part}"`).join(' ');
}

/**
 * Starts a program that is not part of Easel and does not end with it. Resolves when it was
 * started: that is when it ended without error, or ran on for a while, like an editor that stays
 * open. The user will not see an error from a program that keeps running.
 * @param waitMs How long a program that has not ended counts as started.
 */
export function startProgram(
  command: string,
  args: readonly string[],
  waitMs = START_WAIT_MS,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const options = { detached: true, stdio: 'ignore', windowsHide: true } as const;
    // Editors are started by scripts like `code.cmd` on Windows, which only a shell can run.
    const child =
      process.platform === 'win32'
        ? spawn(windowsCommandLine(command, args), { ...options, shell: true })
        : spawn(command, [...args], options);
    const timer = setTimeout(() => {
      child.unref();
      resolve();
    }, waitMs);
    const fail = (reason: string): void => {
      clearTimeout(timer);
      reject(new Error(`Could not start "${command}": ${reason}`));
    };
    child.on('error', (error) => fail(error.message));
    child.on('exit', (code) => {
      if (code === 0 || code === null) {
        clearTimeout(timer);
        resolve();
      } else {
        fail(`it stopped with the code ${code}. Is it installed, and on the PATH?`);
      }
    });
  });
}

/**
 * Opens a project, and a file of it if one is given, in the user's code editor, and brings the
 * editor to the front.
 * @param preferencesFile The JSON file with `codeEditor`. It need not exist.
 * @param place Where in the file to go, in the editors that can be told.
 */
export async function openInCodeEditor(
  preferencesFile: string,
  project: string,
  file?: string,
  place?: FilePlace,
  bringToFront: typeof focusCodeEditor = focusCodeEditor,
): Promise<void> {
  const command = codeEditorCommand(readPreferences(preferencesFile));
  const args = codeEditorArguments(command, project, file, place);
  const started = startProgram(command, args);
  // Right away, while Easel is still in front: an editor that stays open is only known to have
  // started after a while.
  const stopFocusing = bringToFront(command, project, args.length > 1 ? file : undefined);
  try {
    await started;
  } catch (error) {
    stopFocusing();
    const how = 'Choose another code editor, or the path of its program, in File ▸ Settings…';
    const where = `(it is "codeEditor" in ${preferencesFile}).`;
    throw new Error(`${(error as Error).message}\n${how} ${where}`, { cause: error });
  }
}
