import { linkStack, type StackPart } from '../../../main/play/runtime/stack.js';
import type { StackFrame } from '../../../shared/problems';
import { h } from './dom';
import { icon, type IconName } from './icons';
import type { ConsoleEntry, ConsoleLog, Severity } from './console-log';

const KINDS: readonly { severity: Severity; label: string; one: string; icon: IconName }[] = [
  { severity: 'error', label: 'Errors', one: 'error', icon: 'close' },
  { severity: 'warning', label: 'Warnings', one: 'warning', icon: 'warning' },
  { severity: 'log', label: 'Logs', one: 'log', icon: 'info' },
];

/** The list follows what is new unless the user scrolled up further than this, in pixels. */
const END_DISTANCE = 20;

/**
 * The Console panel, like Unity's: what is wrong in the project and what the games print, one row
 * each. The selected row is shown in full below the list, with the calls that led to it, and a double
 * click goes to where it is.
 */
export class ConsolePanel {
  readonly element: HTMLElement;
  private readonly list = h('div', {
    class: 'console-list',
    attrs: { role: 'listbox', tabindex: '0', 'aria-label': 'Messages' },
  });
  private readonly details = h('div', { class: 'console-details', attrs: { tabindex: '0' } });
  private readonly search = h('input', {
    class: 'project-search',
    attrs: { type: 'search', placeholder: 'Search', 'aria-label': 'Search messages' },
  });
  private readonly toggles = new Map<Severity, HTMLButtonElement>();
  private readonly hidden = new Set<Severity>();
  private readonly rows = new Map<string, { entry: ConsoleEntry; row: HTMLElement }>();
  private shown: ConsoleEntry[] = [];
  private selected: string | null = null;
  private isFollowing = true;
  private isScheduled = false;

  /**
   * @param open Goes to where an entry is.
   * @param isShown Whether the panel can be seen. Call {@link refresh} when that changes.
   */
  constructor(
    private readonly log: ConsoleLog,
    private readonly open: (entry: ConsoleEntry) => void,
    private readonly isShown: () => boolean,
  ) {
    const clear = h('button', {
      class: 'icon-button',
      text: 'Clear',
      title: 'Clear what games printed. Problems stay until they are solved.',
      attrs: { type: 'button' },
    });
    clear.addEventListener('click', () => log.clearGame());
    this.search.addEventListener('input', () => this.render());
    this.search.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || this.search.value === '') return;
      e.stopPropagation();
      this.search.value = '';
      this.render();
    });
    const spacer = h('span', { class: 'console-spacer' });
    const toolbar = h('div', { class: 'panel-toolbar' }, clear, this.search, spacer);
    for (const { severity, label, icon: name } of KINDS) {
      const toggle = h(
        'button',
        {
          class: `icon-button console-toggle ${severity}`,
          title: `Show or hide ${label.toLowerCase()}`,
          attrs: { type: 'button', 'aria-label': label, 'aria-pressed': 'true' },
        },
        icon(name),
        h('span', { class: 'console-number' }),
      );
      toggle.addEventListener('click', () => {
        if (!this.hidden.delete(severity)) this.hidden.add(severity);
        toggle.setAttribute('aria-pressed', String(!this.hidden.has(severity)));
        this.render();
      });
      this.toggles.set(severity, toggle);
      toolbar.append(toggle);
    }
    this.element = h('div', { class: 'console-panel' }, toolbar, this.list, this.details);

    this.list.addEventListener('scroll', () => {
      const { scrollHeight, scrollTop, clientHeight } = this.list;
      this.isFollowing = scrollHeight - scrollTop - clientHeight < END_DISTANCE;
    });
    this.list.addEventListener('keydown', (e) => this.handleKey(e));
    log.events.on('changed', () => this.schedule());
    this.render();
  }

  /** Shows an entry and selects it, also if it was filtered out. */
  reveal(entry: ConsoleEntry): void {
    if (this.hidden.delete(entry.severity)) {
      this.toggles.get(entry.severity)!.setAttribute('aria-pressed', 'true');
    }
    if (!this.matchesSearch(entry)) this.search.value = '';
    this.selected = entry.key;
    this.isFollowing = false;
    this.render();
    this.scrollToSelected();
  }

  /** Call when the panel comes into view. It does nothing while it cannot be seen. */
  refresh(): void {
    this.render();
  }

  private schedule(): void {
    if (this.isScheduled || !this.isShown()) return;
    this.isScheduled = true;
    requestAnimationFrame(() => {
      this.isScheduled = false;
      this.render();
    });
  }

  private render(): void {
    const { entries } = this.log;
    for (const { severity, label } of KINDS) {
      const number = entries.reduce((n, e) => (e.severity === severity ? n + e.count : n), 0);
      const toggle = this.toggles.get(severity)!;
      toggle.querySelector('.console-number')!.textContent = String(number);
      toggle.setAttribute('aria-label', `${label}: ${number}`);
    }
    this.shown = entries.filter((e) => !this.hidden.has(e.severity) && this.matchesSearch(e));
    if (!entries.some(({ key }) => key === this.selected)) this.selected = null;

    const isFollowing = this.isFollowing;
    const { scrollTop } = this.list;
    const rows = this.shown.map((entry) => this.rowOf(entry));
    const empty = entries.length > 0 ? 'No messages match the filters' : 'No problems';
    this.list.replaceChildren(
      ...(rows.length > 0 ? rows : [h('div', { class: 'empty-state', text: empty })]),
    );
    // Only messages of games come at the end. Problems are read from the top.
    const hasMessages = this.shown.some(({ time }) => time !== null);
    this.list.scrollTop = isFollowing && hasMessages ? this.list.scrollHeight : scrollTop;
    const keys = new Set(entries.map(({ key }) => key));
    for (const key of this.rows.keys()) if (!keys.has(key)) this.rows.delete(key);
    this.showSelected();
  }

  private matchesSearch({ text, place, origin }: ConsoleEntry): boolean {
    const words = this.search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const all = `${text} ${place} ${origin}`.toLowerCase();
    return words.every((word) => all.includes(word));
  }

  private rowOf(entry: ConsoleEntry): HTMLElement {
    const known = this.rows.get(entry.key);
    if (known && known.entry.count === entry.count && known.entry.time === entry.time) {
      known.entry = entry;
      return known.row;
    }
    const { severity, text, origin, place, count, time, key } = entry;
    const kind = KINDS.find((k) => k.severity === severity)!;
    const row = h(
      'div',
      {
        class: `console-row ${severity}`,
        dataset: { key },
        attrs: { role: 'option' },
        ...(entry.target ? { title: 'Double-click to go there' } : {}),
      },
      icon(kind.icon),
      time !== null && h('span', { class: 'console-time', text: formatTime(time) }),
      h('span', { class: 'console-text', text: firstLine(text) }),
      count > 1 && h('span', { class: 'console-count', text: String(count) }),
      h('span', { class: 'console-place', text: place }),
      h('span', { class: 'console-origin', text: origin }),
    );
    row.addEventListener('click', () => this.select(key));
    row.addEventListener('dblclick', () => this.openKey(key));
    this.rows.set(key, { entry, row });
    return row;
  }

  private select(key: string): void {
    this.selected = key;
    this.showSelected();
  }

  private openKey(key: string | null): void {
    // The entry of now: the object of a problem can be another one after the scene was read again.
    const entry = this.log.entries.find((e) => e.key === key);
    if (entry) this.open(entry);
  }

  private showSelected(): void {
    for (const [key, { row }] of this.rows) {
      const isSelected = key === this.selected;
      row.classList.toggle('selected', isSelected);
      row.setAttribute('aria-selected', String(isSelected));
    }
    const entry = this.log.entries.find(({ key }) => key === this.selected);
    this.details.hidden = !entry;
    const nodes = entry ? this.detailsOf(entry) : [];
    const text = nodes.map((node) => node.textContent).join('');
    // Writing it again would drop what the user has selected in it.
    if (this.details.textContent !== text) this.details.replaceChildren(...nodes);
  }

  /** The whole text of an entry and where it comes from, with links to the lines of code. */
  private detailsOf(entry: ConsoleEntry): Node[] {
    const { text, place, target } = entry;
    const isCode = target !== null && 'path' in target;
    const position = isCode ? [{ ...target, name: '' }] : [];
    const parts = linkStack(text, entry.stack.length > 0 ? entry.stack : position);
    const rest: StackPart[] = isCode || !place ? parts.rest : [place];
    const all = [
      ...parts.text,
      ...(parts.text.length > 0 && rest.length > 0 ? ['\n'] : []),
      ...rest,
    ];
    return all.map((part) =>
      typeof part === 'string'
        ? document.createTextNode(part)
        : this.linkTo(entry, part.text, part.frame),
    );
  }

  private linkTo(entry: ConsoleEntry, text: string, frame: StackFrame): HTMLElement {
    // Not a button, whose text cannot be selected with the rest.
    const link = h('span', {
      class: 'console-link',
      text,
      title: 'Open in the code editor',
      attrs: { role: 'link', tabindex: '0' },
    });
    const open = (): void => this.open({ ...entry, target: frame });
    link.addEventListener('click', open);
    link.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') open();
    });
    return link;
  }

  private scrollToSelected(): void {
    const selected = this.selected === null ? undefined : this.rows.get(this.selected);
    selected?.row.scrollIntoView?.({ block: 'nearest' });
  }

  private handleKey(e: KeyboardEvent): void {
    const index = this.shown.findIndex(({ key }) => key === this.selected);
    const last = this.shown.length - 1;
    let next: number;
    if (e.key === 'ArrowDown') next = Math.min(last, index + 1);
    else if (e.key === 'ArrowUp') next = index < 0 ? last : Math.max(0, index - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    else {
      if (e.key !== 'Enter' || index < 0) return;
      e.preventDefault();
      this.openKey(this.selected);
      return;
    }
    e.preventDefault();
    const entry = this.shown[next];
    if (!entry) return;
    this.select(entry.key);
    this.scrollToSelected();
  }
}

/**
 * The line along the bottom of the editor: the most important error or warning, and how many of
 * them there are. Clicking it shows them in the Console panel.
 */
export class StatusLine {
  readonly element = h('button', { class: 'status-line', attrs: { type: 'button' } });

  constructor(
    private readonly log: ConsoleLog,
    show: (entry: ConsoleEntry | null) => void,
  ) {
    this.element.addEventListener('click', () => show(log.latest));
    log.events.on('changed', () => this.render());
    this.render();
  }

  private render(): void {
    const { latest, entries, isChecking } = this.log;
    const counts = KINDS.filter(({ severity }) => severity !== 'log').map((kind) => {
      const count = entries.reduce((n, e) => (e.severity === kind.severity ? n + e.count : n), 0);
      const name = count === 1 ? kind.one : `${kind.one}s`;
      const title = `${count} ${name}`;
      const state = count > 0 ? kind.severity : '';
      return h(
        'span',
        { class: `status-count ${state}`, title, attrs: { 'aria-label': title } },
        icon(kind.icon),
        String(count),
      );
    });
    const kind = latest && KINDS.find(({ severity }) => severity === latest.severity)!;
    const idle = isChecking ? 'Checking the code…' : 'No problems';
    const text = latest ? firstLine(latest.text) : idle;
    const hint = 'Click to show the Console';
    this.element.title = latest ? `${latest.text}\n\n${hint}` : hint;
    this.element.className = `status-line ${latest?.severity ?? ''}`;
    this.element.replaceChildren(
      icon(kind ? kind.icon : isChecking ? 'spinner' : 'check'),
      h('span', { class: 'status-text', text }),
      h('span', { class: 'status-place', text: latest?.place ?? '' }),
      ...counts,
    );
  }
}

function firstLine(text: string): string {
  return text.trimStart().split('\n', 1)[0]!;
}

/** The local time of day, such as `14:03:07`. */
function formatTime(time: number): string {
  const date = new Date(time);
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
}
