import { CLAUDE_TOOLS } from './claude-tools';
import { isRecord } from './records';

/**
 * The tools that packages add to those of Easel for the AI. The editor UI has their code and tells
 * the main process about them, which offers them to Claude Code and Codex.
 */
export interface PackageTool {
  /** The package that it is from. */
  package: string;
  /** What the AI calls it: the name of the package, `_` and its own name. */
  name: string;
  /** What the chat calls it, with the title of the package. */
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** Whether the editor saves after it. */
  changes: boolean;
}

/** Something that a tool is called with. */
export interface ToolInput {
  name: string;
  type: 'string' | 'number' | 'boolean';
  description: string;
  array?: boolean;
  options?: readonly string[];
  min?: number;
  max?: number;
  optional?: boolean;
}

/** With `mcp__easel__` before it, a name can have 64 characters. */
const MAX_NAME = 52;
/** Every chat has the tools in it all the time. */
export const MAX_PACKAGE_TOOLS = 4000;
export const MAX_ALL_TOOLS = 12_000;

/** What the AI calls the tool of a package. Throws a message for its author if it cannot. */
export function toolNameOf(packageName: string, name: unknown): string {
  if (typeof name !== 'string' || !/^[a-z][a-z0-9_]*$/.test(name)) {
    throw new Error(
      `${JSON.stringify(name)} is no name for a tool: use lowercase letters, digits and _, and start with a letter.`,
    );
  }
  const full = `${packageName.replaceAll('-', '_')}_${name}`;
  if (full.length > MAX_NAME) {
    throw new Error(`The tool ${full} can have ${MAX_NAME} characters in its name.`);
  }
  if (CLAUDE_TOOLS.some((tool) => tool.name === full)) {
    throw new Error(`Easel itself has a tool ${full}. Choose another name.`);
  }
  return full;
}

/**
 * Describes what a tool is called with, as JSON Schema. It is made here instead of by packages, as
 * one that is wrong would keep every chat from starting.
 */
export function schemaOf(inputs: readonly ToolInput[]): Record<string, unknown> {
  if (!isList(inputs)) throw new Error('"input" of a tool has to be a list.');
  const properties = Object.fromEntries(inputs.map((input) => [input.name, propertyOf(input)]));
  if (Object.keys(properties).length < inputs.length) {
    throw new Error('Two values in "input" of a tool have the same name.');
  }
  const required = inputs.filter(({ optional }) => !optional).map(({ name }) => name);
  return { type: 'object', properties, required, additionalProperties: false };
}

function propertyOf(input: ToolInput): Record<string, unknown> {
  const { name, type, description, array, options, min, max } = input;
  if (typeof name !== 'string' || !/^[a-zA-Z][\w]{0,63}$/.test(name)) {
    throw new Error(`${JSON.stringify(name)} is no name for a value in "input" of a tool.`);
  }
  if (!['string', 'number', 'boolean'].includes(type)) {
    throw new Error(`"type" of ${name} has to be string, number or boolean.`);
  }
  if (!isText(description)) throw new Error(`${name} needs a "description" for the AI.`);
  const hasTexts = isList(options) && options?.length && options.every(isText);
  if (options !== undefined && (type !== 'string' || !hasTexts)) {
    throw new Error(`"options" of ${name} has to be a list of texts, for the type string.`);
  }
  for (const limit of [min, max]) {
    if (limit !== undefined && (type !== 'number' || !Number.isFinite(limit))) {
      throw new Error(`"min" and "max" of ${name} have to be numbers, for the type number.`);
    }
  }
  const value = {
    type,
    ...(options ? { enum: [...new Set(options)] } : {}),
    ...(min === undefined ? {} : { minimum: min }),
    ...(max === undefined ? {} : { maximum: max }),
  };
  return array ? { type: 'array', items: value, description } : { ...value, description };
}

/** Throws a message for the AI if a tool cannot be called with this. */
export function checkToolInput(
  inputs: readonly ToolInput[],
  values: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const names = inputs.map(({ name }) => name);
  const unknown = Object.keys(values).find((name) => !names.includes(name));
  if (unknown !== undefined) {
    throw new Error(`There is no "${unknown}". Possible: ${names.join(', ') || 'nothing'}`);
  }
  const given = inputs.flatMap((input) => {
    // A program can write null for what it leaves out.
    const value = Object.hasOwn(values, input.name) ? (values[input.name] ?? undefined) : undefined;
    if (value === undefined && input.optional) return [];
    const list = input.array ? value : [value];
    if (!Array.isArray(list) || !list.every((item) => fits(input, item))) {
      throw new Error(`"${input.name}" has to be ${wordsFor(input)}.`);
    }
    return [[input.name, value] as const];
  });
  return Object.fromEntries(given);
}

function fits({ type, options, min, max }: ToolInput, value: unknown): boolean {
  if (typeof value !== type) return false;
  if (options && !options.includes(value as string)) return false;
  if (typeof value !== 'number') return true;
  return Number.isFinite(value) && value >= (min ?? -Infinity) && value <= (max ?? Infinity);
}

function wordsFor({ type, array, options, min, max }: ToolInput): string {
  const limits = [
    ...(min === undefined ? [] : [`at least ${min}`]),
    ...(max === undefined ? [] : [`at most ${max}`]),
  ].join(' and ');
  const what = options
    ? `one of ${options.map((option) => JSON.stringify(option)).join(', ')}`
    : `a ${type}${limits && ` of ${limits}`}`;
  return array ? `a list, each ${what}` : what;
}

/** How many characters a chat has in it because of tools. */
export function lengthOfTools(tools: readonly PackageTool[]): number {
  return tools.reduce((sum, tool) => sum + JSON.stringify(offered(tool)).length, 0);
}

/** What the program of a chat is told about a tool. */
export function offered({
  name,
  title,
  description,
  inputSchema,
}: Pick<PackageTool, 'name' | 'title' | 'description' | 'inputSchema'>): Record<string, unknown> {
  return { name, title, description, inputSchema };
}

/** True for what the editor UI can send, which goes to the programs of the chats. */
export function isPackageTools(value: unknown): value is PackageTool[] {
  return (
    Array.isArray(value) && value.every(isPackageTool) && lengthOfTools(value) <= MAX_ALL_TOOLS
  );
}

function isPackageTool(value: unknown): value is PackageTool {
  if (!isRecord(value)) return false;
  const { package: from, name, title, description, inputSchema, changes } = value;
  return (
    [from, name, title, description].every(isText) &&
    /^\w{1,52}$/.test(name as string) &&
    isRecord(inputSchema) &&
    typeof changes === 'boolean'
  );
}

/** Packages can be written without types, so anything can be in place of a list. */
function isList(value: unknown): boolean {
  return Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}
