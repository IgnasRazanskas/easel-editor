/** The versions of the project from before and after each message to an AI, to go back to. */

import {
  HISTORY_LIMITS,
  type AgentId,
  type HistoryEntry,
  type HistoryPoint,
  type ProjectHistory,
} from '../../../shared/claude';
import { timeAgo } from '../launcher/time-ago';
import { agentMark } from './agent-mark';
import { h } from './dom';
import { icon } from './icons';
import { formatSize } from './project-details';
import { button } from './settings-dialog';

type Side = HistoryPoint['side'];
/** The same version can be asked about below its message, and in the timeline. */
type Place = 'chat' | 'timeline';

export interface HistoryActions {
  /** Whether something is done in any chat, or the project is going back already. */
  isBusy(): boolean;
  /** Who a chat is with. Undefined if it was deleted. */
  agentOf(chat: string): AgentId | undefined;
  goBack(point: HistoryPoint): void;
  setLimit(limit: number): void;
  clear(): void;
}

const BUSY = 'Wait until the AI is done, or stop it';

/** Shows the history as a timeline, and below the messages of the open chat. */
export class HistoryView {
  readonly element = h('div', { class: 'claude-history' });

  private history: ProjectHistory | null = null;
  /** What the user is asked about before it happens. */
  private asking: (HistoryPoint & { place: Place }) | 'clear' | null = null;
  /** What is below the messages of the open chat, by the id of the message. */
  private readonly marks = new Map<string, HTMLElement>();
  /** The entries whose changed files are shown. */
  private readonly opened = new Set<string>();

  private readonly limit = h('select', { attrs: { 'aria-label': 'Messages to keep' } });
  private readonly size = h('span', { class: 'dim' });
  private readonly clearButton = button('Clear History', () => this.ask('clear'));
  private readonly clearing = h('div');
  private readonly timeline = h('ol', { class: 'claude-timeline' });

  constructor(private readonly actions: HistoryActions) {
    this.clearButton.prepend(icon('trash'));
    for (const count of HISTORY_LIMITS) {
      this.limit.add(new Option(count === 0 ? 'no messages' : `${count} messages`, String(count)));
    }
    this.limit.title = 'Older ones are deleted when you send the next message';
    this.limit.addEventListener('change', () => actions.setLimit(Number(this.limit.value)));
    this.element.append(
      h('p', {
        class: 'dim',
        text: 'The project from before and after each message. Go back to any of them, and forward again.',
      }),
      h(
        'div',
        { class: 'claude-history-options' },
        h('label', {}, 'Keep the last ', this.limit),
        this.size,
        this.clearButton,
      ),
      this.clearing,
      this.timeline,
    );
  }

  show(history: ProjectHistory): void {
    this.history = history;
    this.render();
  }

  /** What to put below a message of the user. It stays up to date until {@link forgetMarks}. */
  mark(item: string): HTMLElement {
    const mark = this.marks.get(item) ?? h('div', { class: 'claude-mark' });
    this.marks.set(item, mark);
    this.renderMark(item, mark);
    return mark;
  }

  /** Call when another chat is shown. */
  forgetMarks(): void {
    this.marks.clear();
    this.asking = null;
  }

  render(): void {
    const focused = document.activeElement?.getAttribute('data-history');
    for (const [item, mark] of this.marks) this.renderMark(item, mark);
    this.renderTimeline();
    if (!focused || document.activeElement?.getAttribute('data-history') === focused) return;
    const places = [this.element, ...this.marks.values()];
    const all = places.flatMap((place) => [...place.querySelectorAll<HTMLElement>('button')]);
    all.find((control) => control.dataset['history'] === focused)?.focus();
  }

  private ask(what: typeof this.asking): void {
    const last = this.asking;
    this.asking = what;
    this.render();
    if (what) {
      const places = [this.element, ...this.marks.values()];
      for (const place of places) place.querySelector<HTMLElement>('.claude-ask button')?.focus();
    } else if (last === 'clear') this.clearButton.focus();
    else if (last) this.findButton(last)?.focus();
  }

  private findButton({ entry, side, place }: HistoryPoint & { place: Place }): HTMLElement | null {
    const key = keyOf(entry, side, place);
    const places = [this.element, ...this.marks.values()];
    for (const element of places) {
      const found = element.querySelector<HTMLElement>(`[data-history="${key}"]`);
      if (found) return found;
    }
    return null;
  }

  private renderMark(item: string, mark: HTMLElement): void {
    const entry = this.history?.entries.find(({ message }) => message?.item === item);
    mark.hidden = !entry;
    mark.replaceChildren(...(entry ? this.versionsOf(entry, 'chat') : []));
  }

  private renderTimeline(): void {
    const { history } = this;
    if (!history) return;
    const { entries, limit, size, current } = history;
    this.limit.value = String(limit);
    this.size.textContent = `${formatSize(size)} used`;
    this.clearButton.disabled = entries.length === 0 || this.actions.isBusy();
    this.clearing.replaceChildren(
      ...(this.asking === 'clear'
        ? [
            this.question(
              'Delete all versions? The project stays as it is now, and the chats are kept.',
              'Delete Versions',
              () => this.actions.clear(),
            ),
          ]
        : []),
    );
    // Several can be the same. The latest is where the user is.
    const here = entries.find(({ before, after }) => before === current || after === current);
    const rows = entries.map((entry) => {
      const { id, time, message } = entry;
      const agent = message ? this.actions.agentOf(message.chat) : undefined;
      return h(
        'li',
        { class: entry === here ? 'here' : '', dataset: { entry: id } },
        h(
          'div',
          { class: 'claude-timeline-title' },
          agent !== undefined && agentMark(agent),
          h('span', {
            class: message ? 'claude-timeline-text' : 'claude-timeline-text dim',
            text: message ? message.text : 'Before you went to another version',
            title: message?.text ?? '',
          }),
          h('span', { class: 'dim', text: timeAgo(time) }),
        ),
        ...this.versionsOf(entry, 'timeline'),
      );
    });
    if (entries.length > 0 && current !== null && !here) {
      const text = 'Now, with changes since the last message';
      rows.unshift(h('li', { class: 'here' }, h('span', { text })));
    }
    if (rows.length === 0) {
      const text =
        limit === 0
          ? 'No versions are kept.'
          : 'There are no versions yet. The next message in a chat makes the first.';
      rows.push(h('li', { class: 'empty-state', text }));
    }
    this.timeline.replaceChildren(...rows);
  }

  /** The versions of an entry, or the question whether to go back to one of them. */
  private versionsOf(entry: HistoryEntry, place: Place): HTMLElement[] {
    const { asking } = this;
    if (asking && asking !== 'clear' && asking.entry === entry.id && asking.place === place) {
      const { side } = asking;
      const when = !entry.message
        ? 'this version'
        : side === 'before'
          ? 'how it was before this message'
          : 'how it was after this message';
      return [
        this.question(
          `Take the whole project to ${when}? That includes what you changed yourself. The project as it is now stays in the history.`,
          'Go to This Version',
          () => this.actions.goBack({ entry: entry.id, side }),
        ),
      ];
    }
    // Before and after are the same if nothing was changed.
    const hasAfter = entry.after !== null && entry.after !== entry.before;
    const row = h(
      'div',
      { class: 'claude-versions' },
      this.versionButton(entry, 'before', place),
      hasAfter && this.versionButton(entry, 'after', place),
    );
    const { changed } = entry;
    if (!changed) return [row];
    const files = changed.count === 1 ? '1 file changed' : `${changed.count} files changed`;
    const text = changed.count === 0 ? 'No files changed' : files;
    if (place === 'chat' || changed.count === 0) {
      row.append(h('span', { class: 'dim', text, title: changed.paths.join('\n') }));
      return [row];
    }
    const more = changed.count - changed.paths.length;
    const paths = more > 0 ? [...changed.paths, `… and ${more} more`] : changed.paths;
    const caret = icon('caret');
    caret.classList.add('claude-caret');
    const details = h(
      'details',
      { class: 'claude-changed dim' },
      h('summary', {}, caret, text),
      h('ul', {}, ...paths.map((path) => h('li', { text: path }))),
    );
    // It is made anew when something changes.
    details.open = this.opened.has(entry.id);
    details.addEventListener('toggle', () => {
      if (details.open) this.opened.add(entry.id);
      else if (details.isConnected) this.opened.delete(entry.id);
    });
    return [row, details];
  }

  private versionButton(entry: HistoryEntry, side: Side, place: Place): HTMLElement {
    const isHere = entry[side] === this.history?.current;
    const name = !entry.message ? 'Go Back' : side === 'before' ? 'Before' : 'After';
    const control = button(name, () => this.ask({ entry: entry.id, side, place }));
    control.prepend(icon(isHere ? 'check' : 'history'));
    control.dataset['history'] = keyOf(entry.id, side, place);
    const isBusy = this.actions.isBusy();
    control.disabled = isHere || isBusy;
    const goal = entry.message ? `how it was ${side} this message` : 'this version';
    control.title = isHere
      ? 'The project is like this now'
      : isBusy
        ? BUSY
        : `Take the project to ${goal}`;
    return control;
  }

  private question(text: string, name: string, action: () => void): HTMLElement {
    const confirm = button(name, () => {
      this.asking = null;
      this.render();
      action();
    });
    confirm.disabled = this.actions.isBusy();
    return h(
      'div',
      { class: 'claude-ask' },
      h('p', { text }),
      confirm,
      button('Cancel', () => this.ask(null)),
    );
  }
}

const keyOf = (entry: string, side: Side, place: Place): string => `${place} ${side} ${entry}`;
