import { h } from './dom';

/**
 * Replaces a label by a text field with its name in it. Enter or clicking elsewhere accepts what
 * was typed, Escape does not.
 * @param done Gets the typed name, or null after Escape. It has to bring the label back.
 * @param selectTo How much of the name is selected at first, so a file can keep its extension.
 */
export function renameInPlace(
  label: Element,
  name: string,
  done: (name: string | null) => void,
  selectTo = name.length,
): void {
  const input = h('input', {
    class: 'inline-rename',
    attrs: { type: 'text', spellcheck: 'false', 'aria-label': 'Name' },
  });
  input.value = name;
  label.replaceWith(input);
  input.focus();
  input.setSelectionRange(0, selectTo);

  let isDone = false;
  const finish = (accept: boolean): void => {
    if (isDone) return;
    isDone = true;
    done(accept ? input.value : null);
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  // Not for the row or tile around it, which would select, open or drag something.
  for (const type of ['click', 'dblclick', 'contextmenu'] as const) {
    input.addEventListener(type, (e) => e.stopPropagation());
  }
}
