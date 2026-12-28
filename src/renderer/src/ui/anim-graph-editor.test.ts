// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  animGraphToJson,
  EMPTY_ANIM_GRAPH,
  type AnimGraph,
  type AnimState,
} from '../../../shared/anim-graph';
import type { ProjectFile } from '../../../shared/project';
import { addTransition } from '../core/anim-graph-edits';
import { Editor } from '../core/editor';
import { Prefab } from '../core/prefabs/prefab';
import type { GameObjectData } from '../core/serialization';
import { lineOf, stateAt } from './anim-graph-canvas';
import { AnimGraphEditor } from './anim-graph-editor';
import { chooseInMenu } from './reference-field.test-helpers';
import { closeContextMenu } from './context-menu';
import { FocusTracker } from './focus-area';
import { createLayout, type Layout } from './layout';

const PATH = 'Robot.animgraph.json';
const IDLE = 'Robot/Idle.anim.glb';
const WALK = 'Robot/Walk.anim.glb';

const state = (name: string, x: number, y: number, clip: string | null = null): AnimState => ({
  name,
  clip,
  speed: 1,
  loop: true,
  position: [x, y],
});

/** Two states next to each other, without any transition. */
const robot: AnimGraph = {
  ...EMPTY_ANIM_GRAPH,
  start: 'Idle',
  states: [state('Idle', 0, 0, IDLE), state('Walk', 200, 0, WALK)],
};

let editor: Editor;
let graphEditor: AnimGraphEditor;
let layout: Layout;
const save = vi.fn((_: readonly string[]) => Promise.resolve(true));

/** Reads the project again with these animation graphs in it. */
function load(...documents: ProjectFile[]): void {
  const assets = [IDLE, WALK].map((path) => ({ path, type: 'animation' }));
  editor.library.setContents({ scripts: [], assets, documents });
}

beforeEach(() => {
  closeContextMenu();
  localStorage.clear();
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  layout = createLayout(root);
  editor = new Editor();
  load({ path: PATH, contents: animGraphToJson(robot) });
  save.mockClear();
  graphEditor = new AnimGraphEditor(editor, layout, new FocusTracker(root), save);
  graphEditor.open(PATH);
});

const graph = (): AnimGraph => editor.library.animGraphs.get(PATH)!;
const arrows = (): string[] => graph().transitions.map(({ from, to }) => `${from} > ${to}`);
const isShown = (): boolean => document.querySelector('.graph-editor') !== null;

const nodes = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.graph-node')];
const nodeNames = (): (string | null)[] =>
  nodes().map((n) => n.querySelector('.graph-node-name')!.textContent);
const node = (name: string): HTMLElement => nodes()[nodeNames().indexOf(name)]!;
const canvas = (): HTMLElement => document.querySelector<HTMLElement>('.graph-canvas')!;

const field = <T extends HTMLElement = HTMLInputElement>(label: string): T => {
  const found = document.querySelector<T>(`.graph-side [aria-label="${label}"]`);
  if (!found) throw new Error(`No field "${label}"`);
  return found;
};

function click(text: string, within = 'button, .menu-item'): void {
  const all = [...document.querySelectorAll<HTMLElement>(within)];
  const found = all.find((e) => (e.querySelector('.menu-label') ?? e).textContent === text);
  if (!found) throw new Error(`No "${text}" among ${all.map((e) => e.textContent).join(', ')}`);
  found.click();
}

function type(label: string, value: string): void {
  field(label).focus();
  field(label).value = value;
  field(label).dispatchEvent(new Event('input'));
  field(label).blur();
}

function choose(label: string, value: string): void {
  field(label).value = value;
  expect(field(label).value).toBe(value);
  field(label).dispatchEvent(new Event('change'));
}

function key(name: string, options: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, ...options });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return graphEditor.handleShortcut(event);
}

/** Nothing has a size or a place in jsdom, so a point on the page is the same one in the graph. */
function drag(target: Element, from: [number, number], to: [number, number], button = 0): void {
  const send = (on: EventTarget, name: string, [clientX, clientY]: [number, number]): void => {
    on.dispatchEvent(new MouseEvent(name, { bubbles: true, button, clientX, clientY }));
  };
  send(target, 'pointerdown', from);
  send(document, 'pointermove', to);
  send(document, 'pointerup', to);
}

function rightClick(target: Element, clientX = 0, clientY = 0): void {
  const options = { bubbles: true, cancelable: true, clientX, clientY };
  target.dispatchEvent(new MouseEvent('contextmenu', options));
}

/** Presses the mouse on something without moving it. */
const press = (target: Element): void => drag(target, [0, 0], [0, 0]);

describe('the Animation Graph panel', () => {
  it('opens as a tab with Scene, closes with Escape and reuses the tab on request', () => {
    const tabs = () =>
      [...document.querySelectorAll('.panel-tabs:has([data-panel="scene"]) .panel-tab')].map(
        (tab) => tab.textContent,
      );
    expect(tabs()).toEqual(['Scene', 'Animation Graph']);
    expect(layout.isActive('animGraph')).toBe(true);
    expect(layout.isActive('scene')).toBe(false);
    expect(nodeNames()).toEqual(['Any State', 'Idle', 'Walk']);
    expect(node('Idle').classList).toContain('start');
    expect(node('Idle').textContent).toBe('IdleIdle'); // the name, and the clip
    key('Escape');
    expect(isShown()).toBe(false);
    expect(layout.isActive('scene')).toBe(true);
    editor.library.events.emit('graph-requested', PATH);
    layout.show('scene');
    editor.library.events.emit('graph-requested', PATH);
    expect(isShown()).toBe(true);
    expect(layout.isActive('animGraph')).toBe(true);
    expect(tabs()).toEqual(['Scene', 'Animation Graph']);
  });

  it('asks before it closes with changes that are not saved', async () => {
    const nothing = (): void => undefined; // jsdom has neither
    Object.assign(HTMLDialogElement.prototype, { showModal: nothing, close: nothing });
    const before = graph();
    const change = (): void =>
      graphEditor.edit('Clear', (value) => ({ ...value, states: [], start: null }));
    const title = (): string | null => document.querySelector('.graph-title')!.textContent;
    const answer = async (text: string): Promise<void> => {
      key('Escape');
      key('Escape'); // asks only once
      expect(document.querySelectorAll('.settings-confirm')).toHaveLength(1);
      click(text, '.settings-confirm button');
      await new Promise((resolve) => setTimeout(resolve));
    };
    change();
    expect(title()).toBe('Robot*');
    await answer('Keep editing');
    expect(isShown()).toBe(true);
    await answer('Save changes');
    expect(save).toHaveBeenCalledWith([PATH]);
    expect(isShown()).toBe(false);
    graphEditor.open(PATH);
    await answer('Discard');
    expect(isShown()).toBe(false);
    expect(graph()).toEqual(before);
    graphEditor.open(PATH);
    expect(title()).toBe('Robot');
  });

  it('leaves Escape to the editor while a panel fills the window', () => {
    document.elementFromPoint = () => document.querySelector('.panel[data-panel="animGraph"]');
    window.dispatchEvent(new MouseEvent('pointermove'));
    layout.toggleFullscreen();
    expect(key('Escape')).toBe(false);
    expect(isShown()).toBe(true);
  });

  it('uses the first area without Scene and switches files in the same tab', () => {
    layout.reset();
    layout.close('scene');
    const other = 'Other.animgraph.json';
    load(
      { path: PATH, contents: animGraphToJson(robot) },
      { path: other, contents: animGraphToJson(EMPTY_ANIM_GRAPH) },
    );
    graphEditor.open(PATH);
    const tab = document.querySelector('.panel-tab[data-panel="animGraph"]')!;
    expect(tab.previousElementSibling?.textContent).toBe('Hierarchy');
    press(node('Idle'));
    graphEditor.open(other);
    expect(document.querySelector('.panel-tab[data-panel="animGraph"]')).toBe(tab);
    expect(nodeNames()).toEqual(['Any State']);
    expect(document.querySelector('.graph-title')?.textContent).toBe('Other');
    expect(key('Delete')).toBe(true);
    expect(graph()).toEqual(robot);
  });

  it('clears the panel if the file is gone and skips invalid graphs', () => {
    load();
    expect(isShown()).toBe(false);
    expect(document.querySelector('.graph-empty')?.textContent).toContain('Project panel');
    load({ path: PATH, contents: '{}' });
    graphEditor.open(PATH);
    expect(isShown()).toBe(false);
    expect(document.querySelector('.notifications')?.textContent).toContain('not a valid');
  });

  it('handles shortcuts and menu commands only while active and focused', () => {
    for (const name of ['Delete', 'w', 'a']) expect(key(name)).toBe(true);
    expect(key('z', { code: 'KeyZ', ctrlKey: true })).toBe(false);
    expect(key(' ', { code: 'Space', shiftKey: true })).toBe(false);
    expect(graphEditor.runCommand({ kind: 'duplicate' })).toBe(true);
    expect(graphEditor.runCommand({ kind: 'undo' })).toBe(false);
    expect(graphEditor.runCommand({ kind: 'create-empty' })).toBe(false);
    press(node('Idle'));
    layout.show('scene');
    expect(key('Delete')).toBe(false);
    layout.show('animGraph');
    press(document.querySelector('.panel[data-panel="hierarchy"]')!);
    expect(key('Delete')).toBe(false);
    expect(graphEditor.runCommand({ kind: 'delete' })).toBe(false);
    expect(graph()).toEqual(robot);
    press(node('Idle'));
    expect(graphEditor.runCommand({ kind: 'delete' })).toBe(true);
    expect(graph().states).toHaveLength(1);
  });

  it('says which clips are missing', () => {
    const broken = { ...robot, states: [state('Idle', 0, 0, 'Gone.anim.glb')] };
    load({ path: PATH, contents: animGraphToJson(broken) });
    expect(node('Idle').classList).toContain('missing');
    expect(node('Idle').textContent).toBe('IdleMissing: Gone');
  });
});

describe('states in the graph panel', () => {
  it('are moved by dragging them, as one undo step', () => {
    drag(node('Walk'), [210, 10], [263, 88]);
    expect(graph().states[1]?.position).toEqual([250, 80]);
    expect(node('Walk').style.left).toBe('250px');
    drag(node('Any State'), [5, -95], [105, -95]);
    expect(graph().anyPosition).toEqual([100, -100]);
    editor.undo();
    editor.undo();
    expect(graph()).toEqual(robot);
    expect(editor.document.dirty).toBe(false); // graphs save themselves
  });

  it('are added where the menu was opened, also with a clip', () => {
    rightClick(canvas(), 48, 203);
    click('Add State', '.menu-item');
    expect(graph().states[2]).toEqual(state('New State', 50, 200));
    expect(document.activeElement).toBe(field('Name')); // to type a name right away
    type('Name', 'Jump');
    expect(nodeNames()).toEqual(['Any State', 'Idle', 'Walk', 'Jump']);

    rightClick(canvas(), 48, 203);
    const items = [...document.querySelectorAll('.menu-item')];
    const submenu = items.find((item) => item.textContent?.startsWith('Add State With Clip'));
    submenu?.dispatchEvent(new Event('pointerenter'));
    click('Robot/Walk');
    expect(graph().states[3]).toEqual(state('Walk (1)', 70, 220, WALK));
  });

  it('are edited on the right', () => {
    press(node('Idle'));
    expect(node('Idle').classList).toContain('selected');
    chooseInMenu('Clip', 'Walk');
    type('Speed', '1.5');
    field('Loop').click();
    expect(graph().states[0]).toMatchObject({ clip: WALK, speed: 1.5, loop: false });
    press(node('Walk'));
    expect(field('Speed').value).toBe('1');
    click('Start With This State');
    expect(graph().start).toBe('Walk');
    expect(node('Walk').classList).toContain('start');
  });

  it('only get names that are possible', () => {
    press(node('Idle'));
    type('Name', 'Walk');
    expect(graph()).toEqual(robot);
    expect(field('Name').value).toBe('Idle');
    expect(document.querySelector('.notifications')?.textContent).toContain('already is a state');
    key('F2');
    expect(document.activeElement).toBe(field('Name'));
    field('Name').value = 'Rest';
    key('Enter');
    expect(graph()).toMatchObject({ start: 'Rest', states: [{ name: 'Rest' }, {}] });
    expect(node('Rest').classList).toContain('selected');
  });

  it('are deleted with their transitions', () => {
    drag(node('Idle').querySelector('.graph-handle')!, [150, 20], [210, 20]);
    press(node('Walk'));
    key('Delete');
    expect(graph()).toMatchObject({ states: [{ name: 'Idle' }], transitions: [] });
    expect(nodeNames()).toEqual(['Any State', 'Idle']);
    key('Delete'); // nothing is selected any more
    press(node('Any State'));
    key('Delete');
    expect(graph().states).toHaveLength(1);
    editor.undo();
    expect(nodeNames()).toEqual(['Any State', 'Idle', 'Walk']);
    expect(arrows()).toEqual(['Idle > Walk']);
  });
});

describe('transitions in the graph panel', () => {
  const connect = (from: string, to: string): void => {
    rightClick(node(from));
    const items = [...document.querySelectorAll('.menu-item')];
    items
      .find((i) => i.textContent?.startsWith('Make Transition'))
      ?.dispatchEvent(new Event('pointerenter'));
    click(to, '.menu:last-child .menu-item');
  };

  it('are made by dragging the dot of a state to another one', () => {
    const handle = node('Idle').querySelector('.graph-handle')!;
    drag(handle, [150, 20], [180, 90]);
    drag(handle, [150, 20], [10, 10]); // to itself
    expect(graph().transitions).toEqual([]);
    drag(handle, [150, 20], [210, 20]);
    expect(graph().transitions).toEqual([
      { from: 'Idle', to: 'Walk', duration: 0.2, exitTime: null, conditions: [] },
    ]);
    expect(document.querySelector('.graph-line')?.classList).toContain('selected');
    expect(
      document.querySelector('.graph-side[aria-label="Selection"] .graph-heading')?.textContent,
    ).toBe('Idle → Walk');
  });

  it('have a duration, an exit time and conditions on parameters', () => {
    click('Add Parameter');
    click('Boolean (true or false)');
    expect(document.activeElement).toBe(field('Parameter 1 Name'));
    type('Parameter 1 Name', 'moving');
    click('Add Parameter');
    click('Trigger (on until a transition uses it)');
    type('Parameter 2 Name', 'jump');
    connect('Idle', 'Walk');
    type('Duration', '0.4');
    field('Wait for Clip').click();
    type('Exit Time', '0');
    type('Exit Time', '0.5');
    click('Add Condition');
    choose('Condition 1 Value', 'false');
    click('Add Condition');
    choose('Condition 2 Parameter', 'jump');
    expect(graph().transitions).toEqual([
      {
        from: 'Idle',
        to: 'Walk',
        duration: 0.4,
        exitTime: 0.5,
        conditions: [
          { parameter: 'moving', is: '==', value: false },
          { parameter: 'jump', is: '==', value: true },
        ],
      },
    ]);
    press(node('Idle'));
    const link = document.querySelector<HTMLElement>('.graph-link')!;
    expect(link.textContent).toBe('→ Walkafter 50% of the clip if moving == false and jump');

    link.click();
    field('Remove Condition 1').click();
    field('Wait for Clip').click();
    expect(graph().transitions[0]).toMatchObject({ exitTime: null, conditions: [{}] });
    press(document.querySelector('.graph-line-hit')!);
    key('Delete');
    expect(graph().transitions).toEqual([]);
  });

  it('are considered in an order that can be changed', () => {
    rightClick(canvas(), 0, 200);
    click('Add State');
    connect('Idle', 'Walk');
    connect('Any State', 'Walk');
    connect('Idle', 'New State');
    press(node('Idle'));
    const links = (): (string | null)[] =>
      [...document.querySelectorAll('.graph-link span:first-child')].map((e) => e.textContent);
    expect(links()).toEqual(['→ Walk', '→ New State']);
    expect(field<HTMLButtonElement>('Move Transition 1 Up').disabled).toBe(true);
    field('Move Transition 2 Up').click();
    expect(links()).toEqual(['→ New State', '→ Walk']);
    expect(arrows()).toEqual(['Idle > New State', 'Any > Walk', 'Idle > Walk']);
  });

  it('have lines next to each other if they join the same states', () => {
    const one = addTransition(robot, 'Idle', 'Walk');
    expect(lineOf(one, 0)).toEqual([
      [75, 20],
      [275, 20],
    ]);
    const both = addTransition(one, 'Walk', 'Idle');
    const heights = [0, 1].map((index) => lineOf(both, index)[0][1]);
    expect(heights).toEqual([27, 13]);
    const same = addTransition(one, 'Idle', 'Walk');
    expect([0, 1].map((index) => lineOf(same, index)[0][1])).toEqual([13, 27]);
    expect([stateAt(robot, [10, 10]), stateAt(robot, [170, 10])]).toEqual([0, null]);
  });
});

describe('blend trees in the graph panel', () => {
  it('are edited in place of the clip of a state', () => {
    click('Add Parameter');
    click('Number (with decimals)');
    type('Parameter 1 Name', 'speed');
    press(node('Idle'));
    choose('Plays', 'blend');
    expect(field('X Parameter').value).toBe('speed');
    click('Add Clip');
    chooseInMenu('Clip 2', 'Walk');
    type('Clip 2 X', '1.5');
    type('Clip 2 Speed', '0');
    expect(graph().states[0]?.blend).toEqual({
      x: 'speed',
      y: null,
      clips: [
        { clip: IDLE, x: 0, y: 0, speed: 1 },
        { clip: WALK, x: 1.5, y: 0, speed: 0.01 },
      ],
    });
    expect(node('Idle').textContent).toBe('IdleBlend of 2 clips');

    expect(document.querySelector('[aria-label="Clip 1 Y"]')).toBeNull();
    choose('Y Parameter', 'speed');
    type('Clip 1 Y', '-1');
    field('Remove Clip 2').click();
    expect(graph().states[0]?.blend).toMatchObject({ y: 'speed', clips: [{ clip: IDLE, y: -1 }] });
    choose('Plays', 'clip');
    expect(graph().states[0]).toEqual(robot.states[0]);
  });
});

describe('layers in the graph panel', () => {
  const layers = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.graph-layer')];

  /** The prefab of a model whose Anim component plays one of the clips. */
  function addModel(): void {
    const object = (id: string, name: string, parent: string | null, ...components: object[]) => ({
      ...{ id, name, parent, components },
    });
    const objects = [
      object('a', 'Robot', null, { type: 'anim', clip: IDLE }),
      object('b', 'Hip', 'a'),
      object('c', 'Spine', 'b'),
      object('d', 'Hand', 'c'),
      object('e', 'Hand', 'b'),
    ];
    editor.library.prefabs.add(new Prefab('Robot.prefab.json', objects as GameObjectData[]));
  }

  it('show states of their own, and what they move', () => {
    addModel();
    click('Add Layer');
    expect(document.activeElement).toBe(field('Name'));
    type('Name', 'Arms');
    expect(nodeNames()).toEqual(['Any State', 'Nothing']);
    expect(document.querySelector('.graph-title')?.textContent).toBe('Robot* ▸ Arms');

    const add = (name: string): void => {
      click('Add Object');
      const search = document.querySelector<HTMLInputElement>('.add-search')!;
      search.value = name;
      search.dispatchEvent(new Event('input'));
      document.querySelector<HTMLElement>('.add-item')!.click();
    };
    add('Spine');
    add('Hand');
    choose('Blending', 'additive');
    type('Weight', '0.5');
    const [arms] = graph().layers;
    // There are two hands, so one of them needs its path.
    expect(arms).toMatchObject({ name: 'Arms', mode: 'additive', weight: 0.5 });
    expect(arms?.mask).toEqual(['Spine', expect.stringMatching(/^Hip\/(Spine\/)?Hand$/)]);
    type('Object 2', 'Head');
    expect(field('Object 2').classList).toContain('missing');
    expect(field('Object 1').classList).not.toContain('missing');
    expect(layers().map((e) => e.textContent)).toEqual(['Base', 'ArmsSpine, Head, additive, 50%']);

    click('Add State');
    type('Name', 'Shoot');
    expect(graph().layers[0]?.states.map(({ name }) => name)).toEqual(['Nothing', 'Shoot']);
    expect(graph().states).toEqual(robot.states);
    layers()[0]!.click();
    expect(nodeNames()).toEqual(['Any State', 'Idle', 'Walk']);
  });

  it('can change their order, and go', () => {
    click('Add Layer');
    click('Add Layer');
    click('Move Up');
    expect(layers().map((e) => e.textContent)).toEqual(['Base', 'New Layer (1)', 'New Layer']);
    expect(layers()[1]?.getAttribute('aria-pressed')).toBe('true');
    expect(field('Name').value).toBe('New Layer (1)');
    click('Remove Layer');
    click('Remove Layer');
    expect(graph()).toEqual(robot);
    expect(nodeNames()).toEqual(['Any State', 'Idle', 'Walk']);
    editor.undo();
    layers()[1]!.click();
    editor.redo(); // the layer that is shown goes
    expect(nodeNames()).toEqual(['Any State', 'Idle', 'Walk']);
  });
});

describe('parameters in the graph panel', () => {
  it('have a type and a value to start with', () => {
    click('Add Parameter');
    click('Integer (whole)');
    type('Parameter 1 Name', 'weapon');
    type('Parameter 1 Value', '2.4');
    expect(graph().parameters).toEqual({ weapon: { type: 'integer', value: 2 } });
    choose('Parameter 1 Type', 'boolean');
    field('Parameter 1 Value').click();
    expect(graph().parameters).toEqual({ weapon: { type: 'boolean', value: true } });
    field('Remove Parameter 1').click();
    expect(graph().parameters).toEqual({});
    editor.undo();
    expect(field('Parameter 1 Name').value).toBe('weapon');
  });

  it('cannot have the same name', () => {
    for (let i = 0; i < 2; i++) {
      click('Add Parameter');
      click('Number (with decimals)');
    }
    expect(Object.keys(graph().parameters)).toEqual(['parameter', 'parameter (1)']);
    type('Parameter 2 Name', 'parameter');
    expect(Object.keys(graph().parameters)).toEqual(['parameter', 'parameter (1)']);
  });
});
