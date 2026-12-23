/** What the Console panel and the line at the bottom of the editor show. */

/** A place in a file. Lines and columns start at 1. */
export interface CodePlace {
  line: number;
  column: number;
}

/** A place in a code file. The path is relative to the project. */
export interface CodePosition extends CodePlace {
  path: string;
}

/** A place that a game was in when it printed something. */
export interface StackFrame extends CodePosition {
  /** The function, such as `Rotate.update`. Empty if it has no name. */
  name: string;
}

/** Something wrong in the code of the project, found without running it. */
export interface CodeProblem extends CodePosition {
  severity: 'error' | 'warning';
  message: string;
}

export interface CodeCheckState {
  isChecking: boolean;
  /** What the last check that finished found. */
  problems: CodeProblem[];
  /** Why the last check could not be done, or null if it could. */
  failure: string | null;
}

/** Something a game printed in a Play window. */
export interface GameMessage {
  severity: 'error' | 'warning' | 'log';
  text: string;
  /** The script that printed it, `engine`, or null if that is not known. */
  source: string | null;
  /** Which player's game it was, starting at 1. */
  player: number;
  /** How many times in a row it was printed. */
  count: number;
  /** When it was last printed, in milliseconds since 1970. */
  time: number;
  /** The line of the project it comes from, or null if that is not known. */
  position: CodePosition | null;
  /** The calls in the project that led to it, the innermost first. Starts at the position. */
  stack: StackFrame[];
}

export function isCodePlace(value: unknown): value is CodePlace {
  const { line, column } = (value ?? {}) as Partial<CodePlace>;
  return [line, column].every((n) => Number.isSafeInteger(n) && (n as number) > 0);
}
