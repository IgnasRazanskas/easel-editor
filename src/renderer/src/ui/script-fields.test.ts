// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { JsonValue, ScriptAttribute, ScriptAttributeType } from '../../../shared/scripts';
import { ColliderComponent } from '../core/components/physics';
import { ScriptComponent } from '../core/components/script';
import { Editor } from '../core/editor';
import { missingRequired } from '../core/required-attributes';
import { closeContextMenu } from './context-menu';
import { FILE_DRAG_TYPE, OBJECT_DRAG_TYPE } from './drag-types';
import { InspectorPanel } from './inspector-panel';
import { chooseInMenu, openMenu, referenceOf, valueOf } from './reference-field.test-helpers';

function attribute(
  name: string,
  type: ScriptAttributeType,
  value: JsonValue,
  extra: Partial<ScriptAttribute> = {},
): ScriptAttribute {
  return { name, type, array: false, default: value, ...extra };
}

let editor: Editor;
let inspector: HTMLElement;

beforeEach(() => {
  document.body.replaceChildren();
  editor = new Editor();
  inspector = new InspectorPanel(editor).element;
  document.body.append(inspector);
});

/** Gives the project a `mover` script with these attributes and adds it to a new object. */
function addMover(...attributes: ScriptAttribute[]): ScriptComponent {
  editor.library.setContents({
    scripts: [{ name: 'mover', path: 'src/scripts/mover.mjs', attributes }],
    assets: [
      { path: 'textures/wood.png', type: 'texture' },
      { path: 'sounds/hit.mp3', type: 'audio' },
    ],
  });
  const object = editor.createEmpty();
  editor.addScript([object], 'mover');
  const script = object.components.find((c) => c instanceof ScriptComponent);
  if (!script) throw new Error('The script was not added');
  return script;
}

function find(label: string): HTMLElement {
  const element = inspector.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (!element) throw new Error(`No "${label}" in the Inspector`);
  return element;
}

function type(label: string, text: string): void {
  const input = find(label) as HTMLInputElement;
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event('input'));
  input.blur();
}

function choose(label: string, value: string): void {
  const select = find(label) as HTMLSelectElement;
  select.value = value;
  select.dispatchEvent(new Event('change'));
}

describe('script attributes in the Inspector', () => {
  it('edits sorted curve keys, switches channels, and undoes a removal', () => {
    const script = addMover(
      attribute('wind', 'curve', {
        type: 0,
        keys: [
          [0, 1],
          [0, 2, 1, 6],
        ],
      }),
    );
    // jsdom cannot open native popovers. Make their inputs focusable for typing.
    find('Wind editor').removeAttribute('popover');
    choose('Wind Channel', '1');
    find('Add Wind key').click();
    expect((find('Wind Value') as HTMLInputElement).value).toBe('4');
    type('Wind Value', '-3');
    type('Wind Time', '0.75');
    choose('Wind Interpolation', '5');
    const edited = {
      type: 5,
      keys: [
        [0, 1],
        [0, 2, 0.75, -3, 1, 6],
      ],
    };
    expect(script.attributes['wind']).toEqual(edited);
    find('Remove Wind key').click();
    expect(script.attributes['wind']).toEqual({
      type: 5,
      keys: [
        [0, 1],
        [0, 2, 1, 6],
      ],
    });
    editor.undo();
    expect(script.attributes['wind']).toEqual(edited);
  });

  it('creates a curve on the first edit and restores the omitted value on undo', () => {
    const script = addMover(attribute('size', 'curve', null));
    find('Size editor').removeAttribute('popover');
    type('Size Value', '2');
    expect(script.attributes['size']).toEqual({ type: 1, keys: [0, 2, 1, 1] });
    editor.undo();
    expect(script.attributes).toEqual({});
  });

  it('starts a list of curve sets with a usable single channel and edits only one entry', () => {
    const script = addMover(attribute('paths', 'curve', [], { array: true, curveSet: true }));
    find('Add to Paths').click();
    find('Add to Paths').click();
    find('Element 1 editor').removeAttribute('popover');
    type('Element 1 Value', '4');
    expect(script.attributes['paths']).toEqual([
      { type: 1, keys: [[0, 0, 1, 1]] },
      { type: 1, keys: [[0, 4, 1, 1]] },
    ]);
  });

  it('shows the values the script declares and saves edits as undo steps', () => {
    const script = addMover(
      attribute('moveSpeed', 'number', 5, { min: 0, max: 10 }),
      attribute('title', 'string', 'Hi', { title: 'Greeting', description: 'Shown on start' }),
      attribute('offset', 'vec3', [0, 1, 0]),
      attribute('tint', 'rgba', [1, 0, 0, 0.5]),
    );
    expect((find('Move Speed') as HTMLInputElement).value).toBe('5');
    expect(find('Greeting').closest<HTMLElement>('.field-row')?.title).toBe('Shown on start');

    type('Move Speed', '25');
    type('Greeting', 'Hello');
    type('Offset Z', '-2');
    const hex = find('Tint color picker').querySelector<HTMLInputElement>('[aria-label="Hex"]')!;
    hex.value = '#00ff00';
    hex.dispatchEvent(new Event('input'));
    hex.dispatchEvent(new Event('blur'));
    expect(script.attributes).toEqual({
      moveSpeed: 10, // the script's maximum
      title: 'Hello',
      offset: [0, 1, -2],
      tint: [0, 1, 0, 0.5],
    });

    editor.undo();
    expect(script.attributes['tint']).toEqual([1, 0, 0, 0.5]);
    editor.undo();
    expect(script.attributes['offset']).toEqual([0, 1, 0]);
    expect((find('Offset Z') as HTMLInputElement).value).toBe('0');
  });

  it('offers the options of an enum and the matching assets of the project', () => {
    const options = [
      { label: 'Walk', value: 1 },
      { label: 'Run', value: 2 },
    ];
    const script = addMover(
      attribute('mode', 'number', 1, { options }),
      attribute('texture', 'asset', null, { assetType: 'texture' }),
    );
    choose('Mode', '2');
    expect(script.attributes['mode']).toBe(2);

    // Only textures, in their folders, and found by searching all of them.
    expect(openMenu('Texture')).toEqual(['None', 'textures']);
    expect(openMenu('Texture', 'textures')).toEqual(['wood.png']);
    chooseInMenu('Texture', 'wood.png');
    expect(script.attributes['texture']).toBe('textures/wood.png');
    expect(valueOf('Texture')).toBe('textures/wood.png');
    chooseInMenu('Texture', 'None');
    expect(script.attributes['texture']).toBeNull();
  });

  it('takes files from the Project panel and prefabs from the Hierarchy', () => {
    const script = addMover(
      attribute('texture', 'asset', null, { assetType: 'texture' }),
      attribute('data', 'asset', null),
    );
    const drop = (label: string, type: string, data: string): void => {
      const dataTransfer = { types: [type], getData: (t: string) => (t === type ? data : '') };
      const event = new MouseEvent('drop', { bubbles: true, cancelable: true });
      referenceOf(label).dispatchEvent(Object.assign(event, { dataTransfer }));
    };
    drop('Texture', FILE_DRAG_TYPE, JSON.stringify(['textures/wood.png']));
    drop('Texture', FILE_DRAG_TYPE, JSON.stringify(['sounds/hit.mp3']));
    expect(script.attributes['texture']).toBe('textures/wood.png');

    const object = editor.createEmpty({ select: false });
    drop('Data', OBJECT_DRAG_TYPE, object.id);
    expect(script.attributes['data'] ?? null).toBeNull();
    expect(document.body.textContent).toContain('cannot be used as Data.');
  });

  it('marks required attributes until they are set', async () => {
    addMover(
      attribute('target', 'entity', null, { required: true }),
      attribute('skins', 'asset', [], { array: true, required: true }),
      attribute('extra', 'asset', null),
    );
    const isMarked = (label: string): boolean =>
      referenceOf(label).closest('.field-row')!.classList.contains('unset');
    const list = (): Element => find('Add to Skins').closest('.field-group')!;
    expect([isMarked('Target'), isMarked('Extra')]).toEqual([true, false]);
    expect(missingRequired(editor)).toEqual([
      'GameObject ▸ Mover ▸ Target',
      'GameObject ▸ Mover ▸ Skins',
    ]);

    find('Add to Skins').click();
    expect(isMarked('Element 0')).toBe(true);
    chooseInMenu('Element 0', 'wood.png');
    expect(isMarked('Element 0')).toBe(false);
    expect(list().classList).not.toContain('unset');

    const goal = editor.createEmpty({ select: false });
    chooseInMenu('Target', goal.name);
    expect(isMarked('Target')).toBe(false);
    expect(missingRequired(editor)).toEqual([]);
    editor.delete([goal]);
    await Promise.resolve(); // the Inspector follows removed objects after an edit
    expect(isMarked('Target')).toBe(true);
  });

  it('does not require what a condition hides', () => {
    addMover(
      attribute('armed', 'boolean', false),
      attribute('ammo', 'asset', null, {
        required: true,
        visibleIf: { op: 'attribute', name: 'armed' },
      }),
    );
    expect(missingRequired(editor)).toEqual([]);
    find('Armed').click();
    expect(missingRequired(editor)).toEqual(['GameObject ▸ Mover ▸ Ammo']);
  });

  it('picks objects of the scene for entity attributes', async () => {
    const script = addMover(attribute('target', 'entity', null));
    const goal = editor.createEmpty({ select: false });
    editor.rename(goal, 'Goal');

    chooseInMenu('Target', 'Goal');
    expect(script.attributes['target']).toBe(goal.id);

    editor.rename(goal, 'Finish');
    expect(find('Target: Finish')).toBeTruthy();
    editor.delete([goal]);
    await Promise.resolve();
    expect(find('Target: Missing')).toBeTruthy();
  });

  it('keeps the objects of the scene and the prefabs on separate tabs', () => {
    const script = addMover(attribute('target', 'entity', null, { required: true }));
    const enemy = editor.createEmpty({ select: false });
    editor.rename(enemy, 'Enemy');
    const prefab = editor.prefabs.create(enemy, 'prefabs');
    editor.rename(editor.createEmpty({ select: false }), 'Goal');
    const rows = (): string[] =>
      [...document.querySelectorAll('.add-row .add-label')].map((row) => row.textContent);
    const tab = (name: string): HTMLElement =>
      [...document.querySelectorAll<HTMLElement>('.add-tab')].find((t) => t.textContent === name)!;

    find('Target: None').click();
    expect(rows()).toContain('Goal');
    expect(rows()).not.toContain('prefabs');
    tab('Assets').click();
    expect(rows()).toEqual(['None', 'prefabs']);
    document.querySelector<HTMLElement>('.add-folder')!.click();
    document.querySelector<HTMLElement>('.add-item:last-child')!.click();
    expect(script.attributes['target']).toBe(prefab.path);
    expect(find('Target: Enemy')).toBeTruthy();
    expect(missingRequired(editor)).toEqual([]);

    // Opens on the tab of what the field holds.
    find('Target: Enemy').click();
    expect(tab('Assets').getAttribute('aria-selected')).toBe('true');
    closeContextMenu();
  });

  it('opens the objects of the scene level by level, and takes a dropped prefab', () => {
    const script = addMover(attribute('target', 'entity', null));
    const player = editor.createEmpty({ select: false });
    editor.rename(player, 'Player');
    const hand = editor.createEmpty({ parent: player, select: false });
    editor.rename(hand, 'Hand');
    editor.rename(editor.createEmpty({ parent: hand, select: false }), 'Finger');
    const rows = (): string[] =>
      [...document.querySelectorAll('.add-row .add-label')].map((row) => row.textContent);
    const openChildren = (name: string): void =>
      document.querySelector<HTMLElement>(`[aria-label="Show children of ${name}"]`)!.click();

    find('Target: None').click();
    expect(rows()).toContain('Player');
    expect(rows()).not.toContain('Hand');
    openChildren('Player');
    expect(rows()).toEqual(['None', 'Hand']);
    openChildren('Hand');
    expect(rows()).toEqual(['None', 'Finger']);
    expect(document.querySelector('.add-back')?.textContent).toBe('‹ Player / Hand');
    document.querySelector<HTMLElement>('.add-back')!.click();
    // A parent is chosen by its row.
    document.querySelector<HTMLElement>('.add-item:last-child')!.click();
    expect(script.attributes['target']).toBe(hand.id);

    // A search finds objects at every depth.
    find('Target: Hand').click();
    const search = document.querySelector<HTMLInputElement>('.add-search')!;
    search.value = 'finger';
    search.dispatchEvent(new Event('input'));
    expect(rows()).toEqual(['Finger']);
    closeContextMenu();

    const prefab = editor.prefabs.create(player, 'prefabs');
    const event = new MouseEvent('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', {
      value: {
        getData: (type: string) => (type === FILE_DRAG_TYPE ? JSON.stringify([prefab.path]) : ''),
      },
    });
    find('Target: Hand').dispatchEvent(event);
    expect(script.attributes['target']).toBe(prefab.path);
  });

  it('edits lists of JSON attributes', () => {
    const schema = [attribute('delay', 'number', 1), attribute('at', 'vec2', [0, 0])];
    const script = addMover(attribute('stops', 'json', [], { array: true, schema }));
    find('Add to Stops').click();
    type('Delay', '3');
    find('Add to Stops').click();
    expect(script.attributes['stops']).toEqual([
      { delay: 3, at: [0, 0] },
      { delay: 3, at: [0, 0] },
    ]);
    type('At Y', '7');
    find('Remove Stops Element 1').click();
    expect(script.attributes['stops']).toEqual([{ delay: 3, at: [0, 7] }]);
  });

  it('hides and disables attributes by their conditions', () => {
    addMover(
      attribute('jump', 'boolean', false),
      attribute('height', 'number', 2, { visibleIf: { op: 'attribute', name: 'jump' } }),
      attribute('sound', 'string', '', { enabledIf: { op: 'attribute', name: 'jump' } }),
    );
    const row = (label: string) => find(label).closest<HTMLElement>('.field-row');
    expect(row('Height')?.hidden).toBe(true);
    expect(row('Sound')?.hasAttribute('inert')).toBe(true);
    find('Jump').click();
    expect(row('Height')?.hidden).toBe(false);
    expect(row('Sound')?.hasAttribute('inert')).toBe(false);
  });

  it('shows headers and spaces above fields, and hides them with their field', () => {
    const inner = attribute('delay', 'number', 1, { header: 'Timing' });
    addMover(
      attribute('jump', 'boolean', false, { header: 'Movement' }),
      attribute('height', 'number', 2, {
        header: 'Air',
        space: true,
        visibleIf: { op: 'attribute', name: 'jump' },
      }),
      attribute('stop', 'json', { delay: 1 }, { schema: [inner] }),
    );
    const above = (label: string): HTMLElement =>
      find(label).closest('.field-row')!.previousElementSibling as HTMLElement;
    expect(above('Jump').textContent).toBe('Movement');
    expect(above('Jump').classList).not.toContain('spaced');
    expect(above('Delay').textContent).toBe('Timing');
    expect(above('Height').classList).toContain('spaced');
    expect(above('Height').hidden).toBe(true);
    find('Jump').click();
    expect(above('Height').hidden).toBe(false);
  });

  it('edits the same script on several objects', () => {
    const first = addMover(attribute('speed', 'number', 1));
    const object = editor.createEmpty();
    editor.addScript([object], 'mover');
    type('Speed', '4');
    editor.setSelection([first.gameObject!, object]);
    expect((find('Speed') as HTMLInputElement).placeholder).toBe('—');
    type('Speed', '8');
    const speeds = editor.selection.map(
      (o) => o.components.find((c) => c instanceof ScriptComponent)?.attributes['speed'],
    );
    expect(speeds).toEqual([8, 8]);
  });

  it('follows changes of the script and keeps values while it is missing', () => {
    const script = addMover(attribute('speed', 'number', 1));
    type('Speed', '4');

    editor.library.setContents({ scripts: [], assets: [] });
    expect(inspector.textContent).toContain('no script named "mover"');
    expect(script.attributes).toEqual({ speed: 4 });

    const attributes = [attribute('speed', 'number', 1), attribute('lives', 'number', 3)];
    const scripts = [{ name: 'mover', path: 'src/scripts/mover.mjs', attributes }];
    editor.library.setContents({ scripts, assets: [] });
    expect((find('Speed') as HTMLInputElement).value).toBe('4');
    expect((find('Lives') as HTMLInputElement).value).toBe('3');
  });

  it('locks an attribute that follows the Collider, until it is set by hand', () => {
    const script = addMover(attribute('size', 'vec3', [1, 1, 1], { from: 'collider.size' }));
    const isLocked = (): boolean => find('Size X').closest('[inert]') !== null;
    expect(isLocked()).toBe(false); // there is nothing to follow
    editor.addComponent(script.gameObject!, new ColliderComponent());
    const link = (): HTMLElement => inspector.querySelector('[aria-label="Link Size"]')!;
    const row = link().closest<HTMLElement>('.field-row')!;
    const isScriptLocked = (): boolean =>
      row.querySelector('[aria-label="Size X"]')!.closest('[inert]') !== null;
    expect(isScriptLocked()).toBe(true);
    expect(link().title).toBe('Follows the size of the Collider. Click to set it by hand.');

    link().click();
    expect(script.getProperty('manual')).toEqual(['size']);
    expect(isScriptLocked()).toBe(false);
    expect(link().getAttribute('aria-pressed')).toBe('false');
    editor.undo();
    expect(script.getProperty('manual')).toEqual([]);
    expect(isScriptLocked()).toBe(true);
  });

  it('can be disabled and is listed under Add Component', () => {
    const script = addMover();
    find('Mover enabled').click();
    expect(script.enabled).toBe(false);

    const menuLabels = (): (string | null)[] => {
      closeContextMenu();
      inspector.querySelector<HTMLElement>('.add-component')?.click();
      // Searching finds scripts in all folders.
      const search = document.querySelector<HTMLInputElement>('.add-search')!;
      search.value = 'mover';
      search.dispatchEvent(new Event('input'));
      return [...document.querySelectorAll('.add-item .add-label')].map((i) => i.textContent);
    };
    expect(menuLabels()).not.toContain('Mover');
    editor.createEmpty();
    expect(menuLabels()).toContain('Mover');
  });
});
