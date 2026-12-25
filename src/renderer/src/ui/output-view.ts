import { linkStack, placesIn } from '../../../main/play/runtime/stack.js';
import type { CodePosition } from '../../../shared/problems';
import { lastOf, joined, type ProgramOutput } from '../../../shared/programs';
import { h } from './dom';

/** How much output is kept, in characters. */
const MAX_OUTPUT = 50_000;
/** How long new output waits for more, in milliseconds. */
const WAIT_MS = 50;

/**
 * What a program or a package prints, with errors in another color and links to the lines of scripts
 * that it names. It follows what is new, unless the user scrolled up to read.
 */
export class OutputView {
  readonly element = h('div', { class: 'output-view' });
  private readonly problemLine = h('div', { class: 'output-problem', attrs: { role: 'alert' } });
  private readonly text = h('pre', { class: 'output-text', attrs: { tabindex: '0' } });
  /** What is not shown yet. */
  private fresh: ProgramOutput[] = [];
  private length = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private isFollowing = true;

  /** @param open Shows a place in the code editor. */
  constructor(
    emptyText: string,
    private readonly open: (place: CodePosition) => void,
  ) {
    this.emptyText = emptyText;
    this.problemLine.hidden = true;
    this.element.append(this.problemLine, this.text);
    this.text.addEventListener('scroll', () => {
      const { scrollHeight, scrollTop, clientHeight } = this.text;
      this.isFollowing = scrollHeight - scrollTop - clientHeight < 20;
    });
  }

  /** Shown while there is no output. */
  set emptyText(text: string) {
    this.text.dataset['empty'] = text;
  }

  write(text: string, isError: boolean): void {
    this.fresh.push({ text, isError });
    this.timer ??= setTimeout(() => this.flush(), WAIT_MS);
  }

  clear(): void {
    this.fresh = [];
    this.length = 0;
    this.text.replaceChildren();
  }

  showProblem(problem: string | null): void {
    this.problemLine.replaceChildren(...this.linked(problem ?? ''));
    this.problemLine.hidden = problem === null;
  }

  /** Needed when the panel is opened again, as a closed one cannot be scrolled. */
  followOutput(): void {
    if (this.isFollowing) this.text.scrollTop = this.text.scrollHeight;
  }

  /** Shows what is new now. The rest stays in place, so that text can be selected meanwhile. */
  flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    for (const { text, isError } of lastOf(joined(this.fresh), MAX_OUTPUT)) {
      const last = this.text.lastElementChild;
      const nodes = this.linked(text);
      if (last && last.classList.contains('error') === isError) last.append(...nodes);
      else this.text.append(h('span', { class: isError ? 'error' : '' }, ...nodes));
      this.length += text.length;
    }
    this.fresh = [];
    while (this.length > MAX_OUTPUT) {
      const first = this.text.firstElementChild!;
      const node = first.firstChild!;
      const { length } = node.textContent!;
      // A link goes as a whole.
      const extra = node instanceof Text ? Math.min(length, this.length - MAX_OUTPUT) : length;
      if (extra < length) (node as Text).deleteData(0, extra);
      else node.remove();
      if (!first.firstChild) first.remove();
      this.length -= extra;
    }
    this.followOutput();
  }

  private linked(text: string): (string | HTMLElement)[] {
    return linkStack(text, placesIn(text)).text.map((part) => {
      if (typeof part === 'string') return part;
      const { path, line, column } = part.frame;
      const open = (): void => this.open({ path, line, column });
      const link = h('span', { class: 'output-link', text: part.text });
      Object.assign(link, { tabIndex: 0, title: 'Open in the code editor', onclick: open });
      link.setAttribute('role', 'link');
      link.onkeydown = (e) => {
        if (e.key === 'Enter') open();
      };
      return link;
    });
  }

  dispose(): void {
    clearTimeout(this.timer);
  }
}
