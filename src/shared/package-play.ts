import type { ProgramOutput } from './programs';

/** What packages show in Play windows, as the editor tells the main process, and that the games. */
export interface PackagesInPlay {
  /** What went wrong, for the messages of the games. */
  problems: string[];
  consoles: ConsoleInPlay[];
}

/** What a package prints. */
export interface ConsoleInPlay {
  /** The package, a slash and its own name for the console. */
  key: string;
  title: string;
  /** What is wrong now. */
  problem: string | null;
  output: ProgramOutput[];
}

export const NOTHING_IN_PLAY: PackagesInPlay = { problems: [], consoles: [] };

/** True for what a window can send, which is written into the pages of games. */
export function isPackagesInPlay(value: unknown): value is PackagesInPlay {
  const { problems, consoles } = (value ?? {}) as Partial<PackagesInPlay>;
  return Array.isArray(problems) && problems.every(isText) && Array.isArray(consoles);
}

function isText(value: unknown): value is string {
  return typeof value === 'string';
}
