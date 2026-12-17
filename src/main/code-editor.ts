import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { readJson } from './projects/json-file';

/** The code editor Easel opens when the user has not chosen another: Visual Studio Code. */
export const DEFAULT_CODE_EDITOR = 'vscode';

/** Names that can be used for `codeEditor` in the preferences file, with the command they run. */
export const CODE_EDITORS: ReadonlyMap<string, string> = new Map([
  ['vscode', 'code'],
  ['vscode-insiders', 'code-insiders'],
  ['vscodium', 'codium'],
  ['cursor', 'cursor'],
  ['windsurf', 'windsurf'],
  ['zed', 'zed'],
  ['sublime', 'subl'],
  ['webstorm', 'webstorm'],
]);

/** How long the editor has to say that it did not start, before it counts as started. */
const START_WAIT_MS = 3000;

/**
 * The command that starts the code editor the user prefers. A name from {@link CODE_EDITORS} stands
 * for its command; any other text is a command or the path of a program, used as it is.
 * @param preferences What was read from the preferences file, which can be anything.
 */
export function codeEditorCommand(preferences: unknown): string {
  const chosen = (preferences as { codeEditor?: unknown } | null | undefined)?.codeEditor;
  const typed = typeof chosen === 'string' ? chosen.trim() : '';
  const text = typed.replace(/^"(.*)"$/, '$1').trim(); // a path may be quoted, as in a shell
  const name = text === '' ? DEFAULT_CODE_EDITOR : text;
  return CODE_EDITORS.get(name.toLowerCase()) ?? name;
}

/** What to start the editor with: the project, so it is the workspace, and the file to show. */
export function codeEditorArguments(project: string, file?: string): string[] {
  return file !== undefined && file !== project && isFile(file) ? [project, file] : [project];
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
 * Opens a project, and a file of it if one is given, in the user's code editor.
 * @param preferencesFile The JSON file with `codeEditor`. It need not exist.
 */
export async function openInCodeEditor(
  preferencesFile: string,
  project: string,
  file?: string,
): Promise<void> {
  const command = codeEditorCommand(readJson(preferencesFile));
  try {
    await startProgram(command, codeEditorArguments(project, file));
  } catch (error) {
    const how = `Choose another editor with "codeEditor" in ${preferencesFile}:`;
    const examples = 'a name like "cursor" or "sublime", or the path of its program.';
    throw new Error(`${(error as Error).message}\n${how} ${examples}`, { cause: error });
  }
}
