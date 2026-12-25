import { lastOf, joined, type ProgramOutput } from '../../../shared/programs';
import { h } from './dom';

/** How much output is kept, in characters, as of the multiplayer server. */
const MAX_OUTPUT = 50_000;
/** How long new output waits for more, in milliseconds. */
const WAIT_MS = 50;

/**
 * What a program or a package prints, with errors in another color. It follows what is new, unless
 * the user scrolled up to read.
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

  constructor(emptyText: string) {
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
    this.problemLine.textContent = problem ?? '';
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
      if (last && last.classList.contains('error') === isError) last.append(text);
      else this.text.append(h('span', { class: isError ? 'error' : '', text }));
      this.length += text.length;
    }
    this.fresh = [];
    while (this.length > MAX_OUTPUT) {
      const first = this.text.firstElementChild!;
      const node = first.firstChild as Text;
      const extra = Math.min(node.length, this.length - MAX_OUTPUT);
      if (extra < node.length) node.deleteData(0, extra);
      else node.remove();
      if (!first.firstChild) first.remove();
      this.length -= extra;
    }
    this.followOutput();
  }

  dispose(): void {
    clearTimeout(this.timer);
  }
}
