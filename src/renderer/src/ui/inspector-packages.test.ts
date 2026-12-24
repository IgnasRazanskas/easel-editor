// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalPackage } from '../../../shared/packages';
import type { Condition } from '../../../shared/scripts';
import type { PackageComponent } from '../core/components/package';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { packageWith } from '../core/package-types.test-helpers';
import type { SceneData } from '../core/serialization';
import { closeContextMenu } from './context-menu';
import { InspectorPanel } from './inspector-panel';

/** `kind === "bag"` */
const isBag: Condition = {
  op: '===',
  left: { op: 'attribute', name: 'kind' },
  right: { op: 'value', value: 'bag' },
};

const TYPE = 'inventory:container';
const inventory: LocalPackage = {
  ...packageWith(
    'inventory',
    [
      {
        type: TYPE,
        title: 'Container',
        description: 'Holds items.',
        property: 'container',
        fields: [
          { name: 'slots', type: 'number', default: 12, description: 'How many fit.' },
          { name: 'kind', type: 'string', options: ['box', 'bag'], default: 'box' },
          { name: 'maxWeight', type: 'number', default: 5, visibleIf: 'kind === "bag"' },
          { name: 'label', type: 'string', required: true },
          { name: 'items', type: 'string', array: true },
          {
            name: 'lock',
            type: 'json',
            schema: [{ name: 'locked', type: 'boolean', title: 'Is Locked' }],
          },
        ],
      },
      { type: 'inventory:weight', title: 'Weight', menu: 'Physics', property: 'weight' },
    ],
    () => isBag,
  ),
  info: { title: 'Inventory Kit' },
};

let editor: Editor;
let inspector: HTMLElement;
let object: GameObject;
const open = vi.fn();

function use(...packages: LocalPackage[]): void {
  editor.library.setContents({ scripts: [], assets: [], packages });
}

beforeEach(() => {
  closeContextMenu();
  open.mockReset();
  editor = new Editor();
  use(inventory);
  inspector = new InspectorPanel(editor, undefined, undefined, undefined, { open }).element;
  document.body.replaceChildren(inspector);
  object = editor.createEmpty();
});

const container = (of = object): PackageComponent =>
  of.getComponentByType(TYPE) as PackageComponent;
const saved = (): object | undefined =>
  (JSON.parse(editor.serialize()) as SceneData).objects[0]?.components[1];
const section = (): HTMLElement =>
  inspector.querySelector<HTMLElement>(`.component[data-type="${TYPE}"]`)!;
const field = (name: string): HTMLInputElement =>
  section().querySelector<HTMLInputElement>(`[aria-label="${name}"]`)!;
const row = (name: string): HTMLElement => field(name).closest<HTMLElement>('.field-row')!;

const rows = (): (string | null)[] =>
  [...document.querySelectorAll('.add-row .add-label')].map((e) => e.textContent);
function click(label: string): void {
  const all = [...document.querySelectorAll<HTMLElement>('.add-row')];
  all.find((r) => r.querySelector('.add-label')?.textContent === label)!.click();
}
function add(folder: string, label: string): void {
  inspector.querySelector<HTMLElement>('.add-component')!.click();
  click(folder);
  click(label);
}
function type(input: HTMLInputElement, value: string): void {
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  input.blur();
}

describe('components of packages in the Inspector', () => {
  it('are added from the group of the package, or the one they name', () => {
    inspector.querySelector<HTMLElement>('.add-component')!.click();
    expect(rows()).toContain('Inventory Kit');
    click('Physics');
    expect(rows()).toContain('Weight');
    document.querySelector<HTMLElement>('.add-back')!.click();
    click('Inventory Kit');
    expect(rows()).toEqual(['Container']);
    click('Container');

    expect(saved()).toEqual({ type: TYPE });
    expect(section().querySelector('.component-title')!.textContent).toBe('Container');
    const { title } = section().querySelector<HTMLElement>('.component-header')!;
    expect(title).toBe('Holds items.\n\nFrom the package Inventory Kit');
    editor.undo();
    expect(object.hasComponent(TYPE)).toBe(false);
    // The package is gone, and with it what it adds.
    use();
    inspector.querySelector<HTMLElement>('.add-component')!.click();
    expect(rows()).not.toContain('Inventory Kit');
  });

  it('have the fields of their type, which can be edited and undone', () => {
    add('Inventory Kit', 'Container');
    expect(field('Slots').value).toBe('12');
    expect(row('Slots').title).toBe('How many fit.');
    type(field('Slots'), '20');
    expect(saved()).toEqual({ type: TYPE, slots: 20 });
    editor.undo();
    expect(field('Slots').value).toBe('12');
    expect(saved()).toEqual({ type: TYPE });

    // Hidden until the condition is met, and marked until it has a value.
    expect(row('Max Weight').hidden).toBe(true);
    const kind = section().querySelector('select')!;
    kind.value = '"bag"';
    kind.dispatchEvent(new Event('change'));
    expect(row('Max Weight').hidden).toBe(false);
    expect(row('Label').classList.contains('unset')).toBe(true);
    type(field('Label'), 'Loot');
    expect(row('Label').classList.contains('unset')).toBe(false);

    field('Add to Items').click();
    type(field('Element 0'), 'key');
    field('Is Locked').click();
    field('Container enabled').click();
    expect(saved()).toEqual({
      type: TYPE,
      enabled: false,
      kind: 'bag',
      label: 'Loot',
      items: ['key'],
      lock: { locked: true },
    });
  });

  it('are edited on all selected objects, and marked where they differ from a prefab', () => {
    add('Inventory Kit', 'Container');
    editor.prefabs.create(object, 'prefabs');
    const prefab = editor.library.prefabs.all[0]!;
    const instance = editor.prefabs.instantiate(prefab);
    editor.setSelection([object, instance]);
    type(field('Slots'), '3');
    expect([object, instance].map((o) => container(o).getProperty('slots'))).toEqual([3, 3]);
    editor.select(instance);
    expect(row('Slots').classList.contains('overridden')).toBe(true);
    expect(row('Label').classList.contains('overridden')).toBe(false);
  });
});

describe('a placeholder in the Inspector', () => {
  const data = { slots: 20, future: [1, 2] };
  const note = (): string => section().querySelector('.component-note')!.textContent;
  const shown = (): string => section().querySelector('.component-data')!.textContent;
  const button = (): HTMLButtonElement | null => section().querySelector('button.list-add');

  beforeEach(() => {
    add('Inventory Kit', 'Container');
    container().replaceValues(data);
  });

  it.each([
    ['does not have the package inventory', []],
    ['Inventory Kit, which adds this component, is not on this computer', [{ available: false }]],
    ['is turned off in the editor', [{ off: true as const }]],
    ['needs a newer Easel', [{ api: 99 }]],
    ['has no component "inventory:container"', [{ components: [] }]],
  ])('says that the package %s, and shows what is saved', (reason, changes) => {
    use(...changes.map((change): LocalPackage => ({ ...inventory, ...change })));
    expect(note()).toContain(reason);
    expect(note()).toContain('The component is kept and saved as it is.');
    expect(JSON.parse(shown())).toEqual(data);
    expect(section().querySelectorAll('input')).toHaveLength(0);
    button()!.click();
    expect(open).toHaveBeenCalledWith('inventory');
    expect(saved()).toEqual({ type: TYPE, ...data });

    use(inventory);
    expect(field('Slots').value).toBe('20');
  });

  it('names a value of another kind, until that is gone', async () => {
    editor.history.transact('Break', () => container().replaceValues({ slots: 'many' }));
    await Promise.resolve();
    expect(note()).toContain('A value cannot be used: "slots" has to be a number.');
    expect(button()).toBeNull();
    editor.undo();
    await Promise.resolve();
    expect(field('Slots').value).toBe('20');

    // Pasting over it replaces everything.
    editor.copyComponent(container());
    container().replaceValues({ slots: 'many', other: 1 });
    editor.pasteComponentValues([container()]);
    expect(saved()).toEqual({ type: TYPE, ...data });
  });
});
