/** Programs that packages run on this computer, as the main process and the window tell each other. */

/** What a program printed in one go. */
export interface ProgramOutput {
  text: string;
  /** Whether it was printed as an error. */
  isError: boolean;
}

export interface ProgramCommand {
  /** A program on the PATH, such as `cargo`, or the path of one. */
  command: string;
  args: string[];
  /** The folder to run it in, relative to the project or absolute. */
  folder: string;
  /** Added to the environment that Easel has. */
  env: Record<string, string>;
  /** What it can read from its input, which ends after that. Null keeps the input open. */
  input: string | null;
}

/** How a program ended. */
export interface ProgramEnd {
  /** Null if it was stopped. */
  code: number | null;
  /** Why it ended, if nobody stopped it and it did not succeed. */
  problem: string | null;
}

/** The output as few pieces, so that each is of another kind than the one before. */
export function joined(pieces: readonly ProgramOutput[]): ProgramOutput[] {
  const result: ProgramOutput[] = [];
  for (const { text, isError } of pieces) {
    const last = result.at(-1);
    if (last?.isError === isError) result[result.length - 1] = { text: last.text + text, isError };
    else result.push({ text, isError });
  }
  return result;
}

/** The end of some output, with so many characters at most. */
export function lastOf(pieces: readonly ProgramOutput[], max: number): ProgramOutput[] {
  const kept: ProgramOutput[] = [];
  let left = max;
  for (const { text, isError } of [...pieces].reverse()) {
    if (left <= 0) break;
    kept.unshift({ text: text.slice(-left), isError });
    left -= text.length;
  }
  return kept;
}

/** Starts the id of a program that only runs for who waits for it. No package can choose that. */
export const RUN_PREFIX = ':';

export function isRun(key: string): boolean {
  return key.includes(`/${RUN_PREFIX}`);
}

export interface ProgramState {
  /** The end of what it printed. */
  output: ProgramOutput[];
  /** How many pieces of output were told so far, which can be more than there are. */
  count: number;
  /** Null while it runs. */
  end: ProgramEnd | null;
}

/** What is new of a program. */
export interface ProgramUpdate extends ProgramState {
  /** The package, a slash and its own name for the program. */
  key: string;
}

/** True for what a package can ask to run. */
export function isProgramCommand(value: unknown): value is ProgramCommand {
  const { command, args, folder, env, input } = (value ?? {}) as Partial<
    Record<keyof ProgramCommand, unknown>
  >;
  const isText = (text: unknown): boolean => typeof text === 'string';
  return (
    isText(command) &&
    command !== '' &&
    Array.isArray(args) &&
    args.every(isText) &&
    isText(folder) &&
    typeof env === 'object' &&
    env !== null &&
    Object.values(env).every(isText) &&
    (input === null || isText(input))
  );
}
