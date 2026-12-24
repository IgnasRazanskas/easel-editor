import { History } from '../core/history';
import { showContextMenu, type MenuEntry } from '../ui/context-menu';
import { h, svg } from '../ui/dom';
import {
  checkboxField,
  colorField,
  fieldGroup,
  fieldRow,
  numberField,
  selectField,
  textField,
  vectorField,
  type Field,
} from '../ui/fields';
import { icon as easelIcon } from '../ui/icons';
import type { Control, ControlOptions, Icon, MenuItem, Ui } from './editor-api';
import type { PackageScope } from './package-scope';

/** Makes the picture of an icon from its name or markup. */
export function pictureOf(icon: Icon): SVGElement {
  return icon.startsWith('<') ? svg(icon) : easelIcon(icon as Exclude<Icon, `<${string}`>);
}

/** The controls of Easel for a package. Their values are its own, so undo leaves them alone. */
export function createUi(scope: PackageScope): Ui {
  /** Builds a field of the Inspector around one value. */
  const control = <T>(
    options: ControlOptions<T>,
    build: (
      targets: { value: T }[],
      get: (target: { value: T }) => T,
      set: (target: { value: T }, value: T) => void,
      history: History,
    ) => Field,
  ): Control<T> => {
    const state = { value: options.value };
    const set = (target: { value: T }, next: T): void => {
      target.value = next;
      // The other parts of the same control, such as the slider of a number.
      field.refresh();
      scope.run(() => options.onChange?.(next));
    };
    // The fields group what is typed into undo steps, which have to go somewhere.
    const history = new History({ get: () => [], set: () => undefined });
    const field = build([state], (target) => target.value, set, history);
    if (options.tip) field.element.title = options.tip;
    return {
      element: field.element,
      get value() {
        return state.value;
      },
      set value(next) {
        state.value = next;
        field.refresh();
      },
      get disabled() {
        return field.element.inert;
      },
      set disabled(isDisabled) {
        field.element.inert = isDisabled;
      },
    };
  };

  return {
    button: (label, onClick, { icon, tip, primary = false } = {}) => {
      const button = h(
        'button',
        {
          class: primary ? 'package-button primary' : 'package-button',
          title: tip,
          attrs: { type: 'button' },
        },
        icon && pictureOf(icon),
        label,
      );
      button.addEventListener('click', () => void scope.run(onClick));
      return button;
    },
    number: (label, { min, max, step, slider, ...options }) =>
      control(options, (...edit) => {
        const range = {
          ...(min === undefined ? {} : { min }),
          ...(max === undefined ? {} : { max }),
          ...(step === undefined ? {} : { step }),
          ...(slider === undefined ? {} : { slider }),
        };
        return numberField(label, ...edit, range);
      }),
    text: (label, { placeholder, ...options }) =>
      control(options, (...edit) => textField(label, ...edit, placeholder)),
    checkbox: (label, options) => control(options, (...edit) => checkboxField(label, ...edit)),
    select: (label, { items, ...options }) =>
      control(options, (...edit) => selectField(label, items, ...edit)),
    color: (label, options) => control(options, (...edit) => colorField(label, ...edit)),
    vector: (label, options) =>
      control(options, (...edit) => vectorField(label, options.value.length, ...edit)),
    row: fieldRow,
    buttons: (...elements) => h('div', { class: 'package-buttons' }, ...elements),
    group: fieldGroup,
    note: (text) => h('p', { class: 'package-note', text }),
    icon: pictureOf,
    menu: (x, y, items) => showContextMenu(x, y, menuEntries(items, scope)),
  };
}

function menuEntries(items: readonly MenuItem[], scope: PackageScope): MenuEntry[] {
  return items.map((item) => {
    const { label = '', disabled = false } = item;
    if (item.separator) return { separator: true };
    if (item.items) return { label, submenu: menuEntries(item.items, scope) };
    return { label, disabled, action: () => void scope.run(() => item.run?.()) };
  });
}
