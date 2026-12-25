/** How the messages and tool calls of a chat look. */

import type { ChatItem, TokenUsage, ToolItem } from '../../../shared/claude';
import { findEaselTool } from '../../../shared/claude-tools';
import { isRecord } from '../../../shared/records';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { renderMarkdown } from './markdown';
import { button } from './settings-dialog';

type Input = Record<string, unknown>;

export interface MessageContext {
  /** The folder of the project, to shorten paths. */
  folder: string;
  /** Opens a file of the project in the code editor. */
  openFile(path: string): void;
  /** The tool calls that the user opened or closed, by id. */
  toggled: Map<string, boolean>;
}

/** Longer changes are cut off. The whole file can be opened. */
const MAX_LINES = 400;
/** How many lines around a change are shown. */
const CONTEXT_LINES = 3;

export function renderItem(item: ChatItem, context: MessageContext): HTMLElement {
  switch (item.kind) {
    case 'user':
      return h('div', { class: 'claude-user', text: item.text });
    case 'assistant':
      return h(
        'div',
        { class: 'claude-text' },
        ...renderMarkdown(item.text, (path) => context.openFile(path)),
      );
    case 'thinking':
      return foldable(
        item.id,
        'claude-thinking',
        [icon('light'), 'Thinking'],
        [h('p', { text: item.text })],
        false,
        context,
      );
    case 'notice':
      return h(
        'div',
        { class: `claude-notice ${item.tone}` },
        icon(item.tone === 'error' ? 'warning' : 'info'),
        h('p', { text: item.text }),
      );
    case 'usage':
      return renderUsage(item);
    case 'tool':
      return renderTool(item, context);
  }
}

const TOKENS = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

function renderUsage({ input, cached, output }: TokenUsage): HTMLElement {
  const [read, again, written] = [input, cached, output].map((n) => TOKENS.format(n));
  const lines = [
    'Tokens that this answer took, in all of its steps together.',
    `New: ${input.toLocaleString()}, read for the first time`,
    `Cached: ${cached.toLocaleString()}, read again for a small part of the price`,
    `Written: ${output.toLocaleString()}, with what was thought`,
  ];
  return h(
    'div',
    { class: 'claude-usage dim', title: lines.join('\n') },
    icon('gauge'),
    h('span', { text: `Tokens: ${read} new · ${again} cached · ${written} written` }),
  );
}

const STATES: Record<ToolItem['state'], string> = {
  running: 'Working',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
};
const STATE_ICONS: Record<ToolItem['state'], IconName> = {
  running: 'spinner',
  done: 'check',
  failed: 'close',
  stopped: 'stop',
};

/** By the name of the tool. Those of Easel go without the name of their server. */
const TOOL_ICONS: Record<string, IconName> = {
  Read: 'file',
  Edit: 'pencil',
  MultiEdit: 'pencil',
  NotebookEdit: 'pencil',
  EditFiles: 'pencil',
  Write: 'filePlus',
  Delete: 'trash',
  Bash: 'output',
  PowerShell: 'output',
  Grep: 'search',
  Glob: 'folder',
  WebFetch: 'globalSpace',
  WebSearch: 'globalSpace',
  Agent: 'bot',
  Task: 'bot',
  TodoWrite: 'checklist',
  AskUserQuestion: 'question',
  ExitPlanMode: 'checklist',
  RequestPermissions: 'shield',
  read_docs: 'book',
  get_scene: 'scene',
  get_objects: 'eye',
  get_project: 'folder',
  get_component_types: 'puzzle',
  create_objects: 'gameObject',
  create_ui: 'ui',
  update_objects: 'sliders',
  move_objects: 'move',
  place_objects: 'move',
  duplicate_objects: 'copy',
  delete_objects: 'trash',
  select_objects: 'target',
  create_prefab: 'prefab',
  apply_to_prefab: 'prefab',
  open_prefab: 'prefab',
  close_prefab: 'back',
  create_scene: 'scene',
  open_scene: 'scene',
  save: 'save',
  update_scene_settings: 'sliders',
  play: 'play',
  read_console: 'output',
  stop_play: 'stop',
  add_package: 'prefab',
};

/** What stands for a tool. Those that are not known, such as of other servers, get a plug. */
export function toolIcon(name: string): SVGSVGElement {
  const known = findEaselTool(name)?.name ?? name;
  return icon(Object.hasOwn(TOOL_ICONS, known) ? TOOL_ICONS[known]! : 'plug');
}

function renderTool(item: ToolItem, context: MessageContext): HTMLElement {
  const { name, input, state, output } = item;
  const named = nameTool(name, input, context.folder);
  // Those of packages have one, as only the main process knew them.
  const { title, subject } = item.title ? { title: item.title, subject: valuesOf(input) } : named;
  const label = STATES[state];
  const stateIcon = icon(STATE_ICONS[state]);
  if (state === 'running') stateIcon.classList.add('claude-spin');
  const mark = h(
    'span',
    { class: `claude-tool-state ${state}`, title: label, attrs: { role: 'img' } },
    stateIcon,
  );
  mark.setAttribute('aria-label', label);
  const summary = [
    h('span', { class: `claude-tool-icon ${state}` }, item.title ? icon('puzzle') : toolIcon(name)),
    h('span', { class: 'claude-tool-title', text: title }),
    h('span', { class: 'claude-tool-subject', text: subject, title: subject }),
    mark,
  ];
  const body = toolDetails(name, input, context);
  // What it says after a change is no news, unless it failed.
  if (output !== '' && (!isChange(name) || state === 'failed')) {
    const kind = state === 'failed' ? 'claude-output missing' : 'claude-output';
    body.push(h('pre', { class: kind, text: output }));
  }
  const isOpen = isChange(name) || name === 'TodoWrite';
  return foldable(item.id, 'claude-tool', summary, body, isOpen, context);
}

/** Something that opens and closes. It stays the way the user left it. */
function foldable(
  id: string,
  kind: string,
  summary: (Node | string)[],
  body: Node[],
  isOpen: boolean,
  { toggled }: MessageContext,
): HTMLElement {
  const caret = icon('caret');
  caret.classList.add('claude-caret');
  const head = h('summary', {}, caret, ...summary);
  const element = h('details', { class: kind }, head, ...body);
  element.open = toggled.get(id) ?? isOpen;
  head.addEventListener('click', () => toggled.set(id, !element.open));
  return element;
}

const isChange = (name: string): boolean =>
  ['Edit', 'MultiEdit', 'NotebookEdit', 'Write', 'Delete', 'EditFiles'].includes(name);

/** The name of a tool for people, and what it is used on. */
export function nameTool(
  name: string,
  input: Input,
  folder: string,
): { title: string; subject: string } {
  const text = (...keys: string[]): string => {
    const value = keys.map((key) => input[key]).find((v) => typeof v === 'string' && v !== '');
    return typeof value === 'string' ? value.split('\n')[0]! : '';
  };
  const path = shortPath(text('file_path', 'notebook_path', 'path'), folder);
  const easel = findEaselTool(name);
  if (easel) return { title: easel.title, subject: subjectOf(input) };
  switch (name) {
    case 'Read':
      return { title: 'Read', subject: path };
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return { title: 'Edit', subject: path };
    case 'EditFiles':
      return { title: 'Edit', subject: `${filesOf(input).length} files` };
    case 'Write':
      return { title: 'Write', subject: path };
    case 'Delete':
      return { title: 'Delete', subject: path };
    case 'Bash':
    case 'PowerShell':
      return { title: 'Run', subject: text('description', 'command') };
    case 'Grep':
      return { title: 'Search', subject: text('pattern') };
    case 'Glob':
      return { title: 'Find files', subject: text('pattern') };
    case 'WebFetch':
      return { title: 'Read a web page', subject: text('url') };
    case 'WebSearch':
      return { title: 'Search the web', subject: text('query') };
    case 'Agent':
    case 'Task':
      return { title: 'Subagent', subject: text('description', 'prompt') };
    case 'TodoWrite':
      return { title: 'Plan', subject: '' };
    case 'AskUserQuestion':
      return { title: 'Question', subject: '' };
    case 'ExitPlanMode':
      return { title: 'Start on the plan', subject: '' };
    case 'RequestPermissions':
      return { title: 'More access', subject: '' };
    case 'UseServer':
      return { title: text('server'), subject: text('description') };
  }
  const [, server, tool] = /^mcp__(.+?)__(.+)$/.exec(name) ?? [];
  const title = server && tool ? `${server}: ${tool}` : name;
  return { title, subject: path || text('command', 'query', 'url', 'name', 'skill') };
}

/** The files that are changed at once, each with the tool that would do it alone. */
function filesOf({ files }: Input): { name: string; input: Input }[] {
  return (Array.isArray(files) ? files : []).flatMap((file: unknown) =>
    isRecord(file) && typeof file.name === 'string' && isRecord(file.input)
      ? { name: file.name, input: file.input }
      : [],
  );
}

/** What a tool of Easel is used on, in a few words. */
function subjectOf(input: Input): string {
  const { objects, ids, page, path, search, template, kind } = input;
  if (Array.isArray(objects)) {
    const names = objects.flatMap((o) => (isRecord(o) && typeof o.name === 'string' ? o.name : []));
    if (names.length > 0 && names.length === objects.length) return names.join(', ');
    return objects.length === 1 ? '1 object' : `${objects.length} objects`;
  }
  if (Array.isArray(ids)) return ids.length === 1 ? '1 object' : `${ids.length} objects`;
  return [page, path, template, kind, search].filter((v) => typeof v === 'string').join(' ');
}

/** The texts and numbers that the tool of a package was called with. */
function valuesOf(input: Input): string {
  return Object.values(input)
    .flat()
    .filter((value) => typeof value === 'string' || typeof value === 'number')
    .join(' ');
}

/** What a tool is about to do, or did: the change of a file, the command and the like. */
export function toolDetails(name: string, input: Input, context: MessageContext): HTMLElement[] {
  const text = (key: string): string => asText(input[key]);
  const parts: HTMLElement[] = [];
  switch (name) {
    case 'Edit':
      parts.push(diffView(text('old_string'), text('new_string')));
      if (input.replace_all === true) {
        parts.push(h('p', { class: 'dim', text: 'Everywhere in the file.' }));
      }
      break;
    case 'MultiEdit':
      for (const edit of Array.isArray(input.edits) ? input.edits : []) {
        if (!isRecord(edit)) continue;
        parts.push(diffView(asText(edit.old_string), asText(edit.new_string)));
      }
      break;
    case 'Write':
      parts.push(diffView('', text('content')));
      break;
    case 'NotebookEdit':
      parts.push(diffView('', text('new_source')));
      break;
    case 'Bash':
    case 'PowerShell':
      if (text('command')) parts.push(h('pre', { text: text('command') }));
      break;
    case 'TodoWrite':
      parts.push(planView(input.todos));
      break;
    case 'ExitPlanMode':
      parts.push(
        h(
          'div',
          { class: 'claude-text' },
          ...renderMarkdown(text('plan'), (path) => context.openFile(path)),
        ),
      );
      break;
    case 'EditFiles':
      for (const file of filesOf(input)) {
        const { title, subject } = nameTool(file.name, file.input, context.folder);
        parts.push(h('p', {}, h('strong', { text: title }), ` ${subject}`));
        parts.push(...toolDetails(file.name, file.input, context));
      }
      break;
    case 'Read':
    case 'Delete':
      break;
    default:
      if (Object.keys(input).length > 0) {
        parts.push(h('pre', { text: JSON.stringify(input, null, 2) }));
      }
  }
  if (text('moved_to') !== '') {
    const goal = shortPath(text('moved_to'), context.folder);
    parts.push(h('p', { class: 'dim', text: `Moved to ${goal}` }));
  }
  const file = text('moved_to') || text('file_path');
  const isThere = name === 'Read' || (isChange(name) && name !== 'Delete');
  if (file !== '' && isThere && !isOutside(file, context.folder)) {
    const open = button('Open in Code Editor', () => context.openFile(file));
    open.prepend(icon('reveal'));
    parts.push(open);
  }
  return parts;
}

const asText = (value: unknown): string => (typeof value === 'string' ? value : '');

function planView(todos: unknown): HTMLElement {
  const items = (Array.isArray(todos) ? todos.filter(isRecord) : []).map((todo) => {
    const isDone = todo.status === 'completed';
    const isActive = todo.status === 'in_progress';
    const mark = h(
      'span',
      { attrs: { role: 'img', 'aria-label': isDone ? 'Done' : isActive ? 'Working' : 'To do' } },
      icon(isDone ? 'check' : isActive ? 'caret' : 'circle'),
    );
    const kind = isDone ? 'done' : isActive ? 'active' : '';
    return h('li', { class: kind }, mark, h('span', { text: String(todo.content) }));
  });
  return h('ul', { class: 'claude-plan' }, ...items);
}

// --- Changes of files ----------------------------------------------------------------------------

export interface ChangedLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

/** The lines that differ, with a few around them. Each change is of one place. */
export function diffLines(before: string, after: string): ChangedLine[] {
  const old = before === '' ? [] : before.split('\n');
  const now = after === '' ? [] : after.split('\n');
  const shorter = Math.min(old.length, now.length);
  let start = 0;
  while (start < shorter && old[start] === now[start]) start++;
  let end = 0;
  while (end < shorter - start && old.at(-1 - end) === now.at(-1 - end)) end++;
  const lines = (kind: ChangedLine['kind'], texts: string[]): ChangedLine[] =>
    texts.map((text) => ({ kind, text }));
  return [
    ...lines('same', old.slice(Math.max(0, start - CONTEXT_LINES), start)),
    ...lines('removed', old.slice(start, old.length - end)),
    ...lines('added', now.slice(start, now.length - end)),
    ...lines('same', now.slice(now.length - end, now.length - end + CONTEXT_LINES)),
  ];
}

const MARKS = { same: ' ', added: '+', removed: '-' };

function diffView(before: string, after: string): HTMLElement {
  const lines = diffLines(before, after);
  const shown = lines
    .slice(0, MAX_LINES)
    .map(({ kind, text }) => h('div', { class: kind, text: `${MARKS[kind]} ${text}` }));
  const more = lines.length - shown.length;
  if (more > 0) shown.push(h('div', { class: 'dim', text: `… ${more} more lines` }));
  return h('pre', { class: 'claude-diff' }, ...shown);
}

// --- Paths ---------------------------------------------------------------------------------------

/** Relative to the project if the file is in it. */
export function shortPath(path: string, folder: string): string {
  const full = path.replaceAll('\\', '/');
  const root = `${folder.replaceAll('\\', '/').replace(/\/$/, '')}/`;
  if (!full.toLowerCase().startsWith(root.toLowerCase())) return full;
  return full.slice(root.length);
}

const isOutside = (path: string, folder: string): boolean =>
  /^(?:[a-z]:)?\//i.test(shortPath(path, folder)) || path.split(/[\\/]/).includes('..');
