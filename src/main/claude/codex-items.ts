/** What Codex says that it did, as the tools of Claude Code that do the same. */

import { isAbsolute, relative, resolve } from 'node:path';
import { asRecord, isRecord } from '../../shared/records';
import type { Message } from './line-process';

/** A tool that is used, with a name that the chat knows. */
export interface ToolUse {
  name: string;
  input: Record<string, unknown>;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
export const records = (value: unknown): Message[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

/** What an item does, apart from texts and changes of files. Null if there is nothing to show. */
export function toolOfItem(item: Message): ToolUse | null {
  switch (item.type) {
    case 'commandExecution':
      return toolOfCommand(item);
    case 'mcpToolCall':
      return {
        name: `mcp__${text(item.server)}__${text(item.tool)}`,
        input: asRecord(item.arguments),
      };
    case 'webSearch':
      return { name: 'WebSearch', input: { query: text(item.query) } };
    case 'imageView':
      return { name: 'Read', input: { file_path: text(item.path) } };
    case 'collabAgentToolCall':
      return { name: 'Agent', input: { prompt: text(item.prompt) || text(item.tool) } };
  }
  return null;
}

/** What came of an item, as the content of a result. */
export function outputOfItem(item: Message): unknown {
  if (item.type === 'commandExecution') return text(item.aggregatedOutput);
  if (item.type !== 'mcpToolCall') return '';
  return text(asRecord(item.error).message) || asRecord(item.result).content || '';
}

export function hasFailed({ status }: Message): boolean {
  return status === 'failed' || status === 'declined';
}

// --- Commands ------------------------------------------------------------------------------------

/** Codex reads files with commands, and says which ones only do that. */
function toolOfCommand(item: Message): ToolUse {
  const command = text(item.command);
  const actions = records(item.commandActions);
  const [first] = actions;
  const isReading = actions.every(({ type }) =>
    ['read', 'listFiles', 'search'].includes(String(type)),
  );
  if (!first || !isReading) return { name: 'Bash', input: commandInput(command) };
  const path = text(first.path);
  if (first.type === 'read') {
    return { name: 'Read', input: { file_path: path || text(first.name), command } };
  }
  if (first.type === 'search') {
    return { name: 'Grep', input: { pattern: text(first.query), path, command } };
  }
  return { name: 'Glob', input: { pattern: path || '.', command } };
}

/** The whole command, and what a shell is started for in it if that is all it is. */
export function commandInput(command: string): Record<string, unknown> {
  const short = withoutShell(command);
  return short === command ? { command } : { command, description: short };
}

const SHELL =
  /^(?:"[^"]*?|\S*?)(?:bash|zsh|sh|pwsh|powershell)(?:\.exe)?"?\s+(?:-(?:NoProfile|NoLogo|NonInteractive|lc|l|c|Command)\s+)+([\s\S]+)$/i;

function withoutShell(command: string): string {
  const inner = SHELL.exec(command)?.[1]?.trim();
  if (!inner) return command;
  const quoted = /^(['"])([\s\S]*)\1$/.exec(inner)?.[2];
  return quoted || inner;
}

// --- Changes of files ----------------------------------------------------------------------------

/** One file of a change, with where it goes if it is moved. */
export interface FileChange {
  path: string;
  movedTo: string | null;
  tool: ToolUse;
}

export function readFileChanges(value: unknown): FileChange[] {
  return records(value).map((change) => {
    const path = text(change.path);
    const kind = isRecord(change.kind) ? change.kind : { type: change.kind };
    const diff = text(change.diff);
    const movedTo = text(kind.move_path) || null;
    if (kind.type === 'add') {
      return { path, movedTo, tool: { name: 'Write', input: { file_path: path, content: diff } } };
    }
    if (kind.type === 'delete') {
      return { path, movedTo, tool: { name: 'Delete', input: { file_path: path } } };
    }
    const edits = readDiff(diff);
    const about = { file_path: path, ...(movedTo === null ? {} : { moved_to: movedTo }) };
    const tool =
      edits.length > 1
        ? { name: 'MultiEdit', input: { ...about, edits } }
        : { name: 'Edit', input: { ...about, ...edits[0] } };
    return { path, movedTo, tool };
  });
}

/** Several files that are changed at once, for a question about all of them. */
export function toolOfChanges(changes: readonly FileChange[]): ToolUse {
  const [first, ...others] = changes;
  if (first && others.length === 0) return first.tool;
  return { name: 'EditFiles', input: { files: changes.map(({ tool }) => tool) } };
}

/** The parts of a unified diff, from before and after. */
export function readDiff(diff: string): { old_string: string; new_string: string }[] {
  const parts: { before: string[]; after: string[] }[] = [];
  for (const line of diff.replace(/\n$/, '').split('\n')) {
    if (line.startsWith('@@')) {
      parts.push({ before: [], after: [] });
      continue;
    }
    const part = parts.at(-1);
    if (!part) continue; // the names of the files
    const mark = line[0];
    if (mark === '\\') continue; // no line break at the end
    if (mark !== '+') part.before.push(line.slice(1));
    if (mark !== '-') part.after.push(line.slice(1));
  }
  return parts.map(({ before, after }) => ({
    old_string: before.join('\n'),
    new_string: after.join('\n'),
  }));
}

/** The editor has the scene open, so what is written to its file would be lost, or lose changes. */
export function isSceneChange({ path, movedTo }: FileChange): boolean {
  return [path, movedTo].some((file) => file?.toLowerCase().endsWith('.scene.json'));
}

/** Folders with settings that can run something. Changes in them are always asked about. */
const GUARDED = /(?:^|[\\/])\.(?:git|codex|agents|claude)(?:[\\/]|$)/i;

/** Whether a change stays in the project, so that it can be made without asking. */
export function isOrdinaryChange(change: FileChange, root: string): boolean {
  return [change.path, change.movedTo ?? change.path].every((file) => {
    if (file === '') return false;
    const inside = relative(root, resolve(root, file));
    const isOutside = inside === '' || /^\.\.(?:[\\/]|$)/.test(inside) || isAbsolute(inside);
    return !isOutside && !GUARDED.test(inside);
  });
}
