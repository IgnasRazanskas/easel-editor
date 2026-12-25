import type { CodePosition, StackFrame } from '../../../shared/problems';

/** Text, or a link to a place in the project. */
export type StackPart = string | { text: string; frame: StackFrame };

export function placesIn(text: string): StackFrame[];

export function isSameStack(a: readonly CodePosition[], b: readonly CodePosition[]): boolean;

export function linkStack(
  text: string,
  stack: readonly StackFrame[],
): { text: StackPart[]; rest: StackPart[] };
