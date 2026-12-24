import { homedir } from 'node:os';
import { join } from 'node:path';
import { findProgram } from '../code-editor';

/**
 * Finds a program by its name: on the PATH, or where installers put it. The PATH of Easel can be from
 * before the program was installed, and apps on macOS do not get the one of the terminal.
 */
export function findInstalled(name: string): string | null {
  const isWindows = process.platform === 'win32';
  const folders = [
    join(process.env['CARGO_HOME'] ?? join(homedir(), '.cargo'), 'bin'),
    ...(isWindows ? [] : [join(homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin']),
  ];
  const program = isWindows && !/\.\w+$/.test(name) ? `${name}.exe` : name;
  for (const place of [name, ...folders.map((folder) => join(folder, program))]) {
    const found = findProgram(place);
    if (found !== null) return found;
  }
  return null;
}
