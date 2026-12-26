import type { AppPart, BuildStepChoice, SavedStep, StepValues } from '../../../shared/build';
import { readOptionValues, type OptionField } from '../../../shared/component-types';
import { labelFromName } from '../../../shared/labels';
import { h } from './dom';
import { button, field } from './settings-dialog';

/** A step that a package adds to builds, as Build Game shows it. */
export interface PackageStep {
  /** The package, a slash and its own name for the step. */
  key: string;
  packageTitle: string;
  title: string;
  description: string;
  icon(): SVGElement;
  /** Where its files go by default, relative to the project. Null if the game gets them. */
  folder: string | null;
  /** What it adds to desktop apps, if it is only for those. */
  app: AppPart | null;
  /** Whether it is on until the user says otherwise. */
  isOn: boolean;
  fields: readonly OptionField[];
}

/** The part of Build Game for one step of a package: a switch, its options and where it builds to. */
export class StepSection {
  readonly element: HTMLElement;
  private readonly isOn: HTMLInputElement;
  private readonly destination = h('input', { attrs: { spellcheck: 'false' } });
  private readonly values: StepValues;

  /**
   * @param saved The choices of the last build.
   * @param destination Where the user built to before. Empty for the default.
   * @param choose Asks for another folder. Null if the user cancelled.
   * @param changed Called after the user changed something.
   */
  constructor(
    private readonly step: PackageStep,
    saved: SavedStep | undefined,
    destination: string,
    choose: (current: string) => Promise<string | null>,
    changed: () => void,
  ) {
    const { title, packageTitle, description, folder, fields } = step;
    this.values = readOptionValues(fields, saved?.options ?? {});
    this.isOn = h('input', {
      class: 'build-switch',
      attrs: { type: 'checkbox', role: 'switch', 'aria-label': title },
    });
    this.isOn.checked = saved?.isOn ?? step.isOn;
    this.destination.value = destination || (folder ?? '');
    this.destination.setAttribute('aria-label', `Destination of ${title}`);
    this.destination.addEventListener('input', changed);
    const details = h(
      'div',
      { class: 'build-step' },
      ...fields.map((option) =>
        optionField(option, this.values[option.name]!, (value) => {
          this.values[option.name] = value;
        }),
      ),
    );
    if (folder !== null) {
      const chooseFolder = async (): Promise<void> => {
        const path = await choose(this.destination.value);
        if (path === null) return;
        this.destination.value = path;
        changed();
      };
      details.append(
        destinationField(
          this.destination,
          button('Choose…', () => void chooseFolder()),
        ),
      );
    }
    const update = (): void => {
      details.hidden = !this.isOn.checked || details.childElementCount === 0;
    };
    this.isOn.addEventListener('change', () => {
      update();
      changed();
    });
    update();
    this.element = h(
      'section',
      {},
      h(
        'label',
        { class: 'build-heading' },
        step.icon(),
        h('h3', { text: title }),
        packageTitle === title ? '' : h('span', { class: 'build-count', text: packageTitle }),
        this.isOn,
      ),
      description ? h('p', { text: description }) : '',
      details,
    );
  }

  get key(): string {
    return this.step.key;
  }

  /** Shows it or not, as some are only for desktop apps. */
  show(isApp: boolean): void {
    this.element.hidden = this.step.app !== null && !isApp;
  }

  /** False while a build could not run this. */
  get isReady(): boolean {
    return !this.isOn.checked || this.step.folder === null || this.destination.value.trim() !== '';
  }

  get choice(): BuildStepChoice {
    const { key, title, folder, app } = this.step;
    const destination = folder === null ? null : this.destination.value.trim() || folder;
    return { key, title, isOn: this.isOn.checked, options: { ...this.values }, destination, app };
  }

  /** Where the user wants it. Empty for the default, which a package can still change. */
  get ownDestination(): string {
    const { destination } = this.choice;
    return destination === this.step.folder ? '' : (destination ?? '');
  }
}

function optionField(
  { name, title, description, type, options, placeholder, min, max, step }: OptionField,
  value: string | number | boolean,
  set: (value: string | number | boolean) => void,
): HTMLElement {
  const create = (): HTMLElement => {
    if (options) {
      const select = h(
        'select',
        {},
        ...options.map(({ label }, i) => h('option', { text: label, attrs: { value: String(i) } })),
      );
      select.selectedIndex = options.findIndex((option) => option.value === value);
      select.addEventListener('change', () => set(options[select.selectedIndex]!.value));
      return select;
    }
    if (type === 'boolean') {
      const input = h('input', { attrs: { type: 'checkbox' } });
      input.checked = value === true;
      input.addEventListener('change', () => set(input.checked));
      return input;
    }
    const input = h('input', { attrs: { type: type === 'number' ? 'number' : 'text' } });
    if (placeholder !== undefined) input.placeholder = placeholder;
    if (type === 'number') {
      input.min = String(min ?? '');
      input.max = String(max ?? '');
      input.step = String(step ?? 'any');
    }
    input.value = String(value);
    if (type === 'string') input.addEventListener('input', () => set(input.value));
    let last = value;
    if (type === 'number') {
      input.addEventListener('change', () => {
        const number = input.valueAsNumber;
        if (Number.isFinite(number)) {
          last = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, number));
          set(last);
        }
        input.value = String(last);
      });
    }
    return input;
  };
  const element = field(title ?? labelFromName(name), create());
  element.className = 'build-field';
  if (description !== undefined) element.title = description;
  return element;
}

export function destinationField(path: HTMLInputElement, choose: HTMLButtonElement): HTMLElement {
  return h(
    'div',
    { class: 'build-field' },
    h('span', { text: 'Destination' }),
    h('span', { class: 'build-destination' }, path, choose),
  );
}
