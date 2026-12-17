import { parseTagInput } from '../../../shared/tags';
import { h } from './dom';

export interface TagEditorOptions {
  /** Names the field, for people who cannot see it. */
  label: string;
  /** The tags to show. Called again by {@link TagEditor.refresh}. */
  tags: () => readonly string[];
  /** Called with the tags the user typed, which are not in the list already. */
  add: (tags: string[]) => void;
  remove: (tag: string) => void;
}

export interface TagEditor {
  readonly element: HTMLElement;
  /** Shows the tags again. What is being typed stays. */
  readonly refresh: () => void;
}

/** How long after typing a tag the next editor of the same field takes over the cursor. */
const KEEP_FOCUS_MS = 1500;

/**
 * Typing a tag can rebuild the whole panel the editor is in, once the change is known. Whoever
 * types several tags in a row should not have to click the field again, so the editor that
 * replaces this one gets the cursor.
 */
let typing: { label: string; at: number } | null = null;

/**
 * The tags of something, as labels that can be removed with their ×, and a field to type more in.
 * `Enter` or a comma adds what was typed; several tags can be typed at once, separated by commas.
 */
export function tagEditor({ label, tags, add, remove }: TagEditorOptions): TagEditor {
  const list = h('span', { class: 'tag-list' });
  const input = h('input', {
    class: 'tag-input',
    attrs: { type: 'text', placeholder: 'Add tag', spellcheck: 'false', 'aria-label': label },
  });
  const element = h('div', { class: 'tags' }, list, input);

  const draw = (): void => {
    const chips = tags().map((tag) => {
      const text = h('span', { class: 'tag-text', text: tag });
      const button = h('button', {
        class: 'tag-remove',
        text: '×',
        title: `Remove ${tag}`,
        attrs: { type: 'button', 'aria-label': `Remove tag ${tag}` },
      });
      button.addEventListener('click', () => remove(tag));
      return h('span', { class: 'tag', title: tag }, text, button);
    });
    list.replaceChildren(...chips);
  };
  /** This editor stays, so no other one has to take over the cursor. */
  const refresh = (): void => {
    if (typing?.label === label) typing = null;
    draw();
  };

  /** Adds what was typed. */
  const commit = (): void => {
    const fresh = parseTagInput(input.value).filter((tag) => !tags().includes(tag));
    input.value = '';
    if (fresh.length > 0) add(fresh);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      typing = { label, at: Date.now() };
      commit();
    } else if (e.key === 'Escape') {
      input.value = '';
      input.blur();
    } else if (e.key === 'Backspace' && input.value === '') {
      const last = tags().at(-1);
      if (last === undefined) return;
      typing = { label, at: Date.now() };
      remove(last);
    }
  });
  input.addEventListener('blur', commit);

  draw();
  if (typing?.label === label && Date.now() - typing.at < KEEP_FOCUS_MS) {
    typing = null;
    // This is not in the page yet.
    queueMicrotask(() => input.focus());
  }
  return { element, refresh };
}
