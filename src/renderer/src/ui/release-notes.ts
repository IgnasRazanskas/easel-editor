import { h } from './dom';
import { icon } from './icons';
import { renderMarkdown } from './markdown';
import './release-notes.css';

export interface ReleaseNotes {
  version: string;
  /** An ISO date. Left out if it is not known. */
  date?: string;
  /** What is new in it, as Markdown. */
  notes: string;
}

export interface ReleaseState {
  isNew: boolean;
  /** Marks the version that is used, such as with `Installed`. */
  mark?: string | false;
  isOpen: boolean;
}

/** One version in a changelog, which opens and closes with a click. */
export function releaseNotes(
  { version, date, notes }: ReleaseNotes,
  { isNew, mark, isOpen }: ReleaseState,
): HTMLElement {
  const day = date ? new Date(date) : null;
  const details = h(
    'details',
    { class: 'release' },
    h(
      'summary',
      {},
      icon('caret'),
      h('span', { class: 'release-version', text: version }),
      isNew && h('span', { class: 'release-tag new', text: 'New' }),
      mark && h('span', { class: 'release-tag', text: mark }),
      day &&
        h('time', {
          text: day.toLocaleDateString(undefined, { dateStyle: 'medium' }),
          title: day.toLocaleString(),
          attrs: { datetime: date! },
        }),
    ),
    // The notes only link to the web, so there are no files to open.
    h(
      'div',
      { class: 'release-notes' },
      ...(notes ? renderMarkdown(notes, () => undefined) : [h('p', { text: 'No notes.' })]),
    ),
  );
  details.open = isOpen;
  return details;
}
