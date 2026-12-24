import { whyMissing } from '../../../shared/component-types';
import type { LocalPackage } from '../../../shared/packages';
import type { PackageComponent } from '../core/components/package';
import { h } from './dom';
import { MIXED, type Field } from './fields';

/**
 * What the Inspector shows of a component that cannot be used here: why, and what is saved of it.
 * @param targets Of one type, one of which is a placeholder at least.
 * @param openPackage Shows a package in the Package Manager.
 */
export function placeholderField(
  packages: readonly LocalPackage[],
  targets: readonly PackageComponent[],
  openPackage?: (name: string) => void,
): Field {
  const note = h('div', { class: 'component-note' });
  const data = h('pre', { class: 'component-data', attrs: { 'aria-label': 'Saved values' } });
  const element = h('div', {}, note, data);

  const first = targets.find((target) => target.problem !== null) ?? targets[0]!;
  const missing = whyMissing(packages, first.type);
  if (missing !== null && openPackage) {
    const button = h('button', {
      class: 'list-add',
      text: 'Open Package Manager',
      attrs: { type: 'button' },
    });
    button.addEventListener('click', () => openPackage(first.packageName));
    element.append(button);
  }

  const refresh = (): void => {
    const reason = missing ?? `A value cannot be used: ${first.problem ?? ''}`;
    note.textContent = `${reason} The component is kept and saved as it is.`;
    const texts = new Set(targets.map(({ saved }) => JSON.stringify(saved, null, 2)));
    const [text = '{}'] = texts;
    data.textContent = texts.size > 1 ? MIXED : text;
    data.hidden = text === '{}' && texts.size === 1;
  };
  refresh();
  return { element, refresh };
}
