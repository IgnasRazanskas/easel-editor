// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LightComponent } from '../core/components/light';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { HierarchyPanel } from './hierarchy-panel';
import { contentsOf } from './kept-elements.test-helpers';

let editor: Editor;
let panel: HierarchyPanel;
const scrolled: string[] = [];

/** The Hierarchy draws after all changes of an edit. */
const update = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));
const rowOf = (object: GameObject, of = panel): HTMLElement =>
  of.element.querySelector<HTMLElement>(`[data-id="${object.id}"]`)!;
const names = (): (string | null)[] =>
  [...panel.element.querySelectorAll('.tree .tree-label')].map((label) => label.textContent);

const search = (of: HierarchyPanel, text: string): void => {
  const field = of.element.querySelector<HTMLInputElement>('.hierarchy-search')!;
  field.value = text;
  field.dispatchEvent(new Event('input'));
};

beforeEach(() => {
  scrolled.length = 0;
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this.querySelector('.tree-label')?.textContent ?? '');
  };
  editor = new Editor();
  panel = new HierarchyPanel(editor);
  document.body.replaceChildren(panel.element);
});

describe('the rows of the Hierarchy', () => {
  let objects: GameObject[];

  beforeEach(async () => {
    objects = ['A', 'B', 'C', 'D'].map((name) => {
      const object = editor.createEmpty({ parent: null });
      editor.rename(object, name);
      return object;
    });
    await update();
  });

  it('stay when something else is edited', async () => {
    const [a, b, c, d] = objects as [GameObject, GameObject, GameObject, GameObject];
    const before = objects.map((object) => rowOf(object));
    editor.rename(b, 'Renamed');
    await update();
    editor.reparent([a], null, { object: d, place: 'after' });
    await update();
    const added = editor.createEmpty({ parent: null });
    await update();
    expect(names()).toEqual(['Renamed', 'C', 'D', 'A', added.name]);
    expect([rowOf(a), rowOf(c), rowOf(d)]).toEqual([before[0], before[2], before[3]]);
    expect(rowOf(b)).not.toBe(before[1]);

    editor.undo();
    editor.undo();
    editor.undo();
    await update();
    expect(names()).toEqual(['A', 'B', 'C', 'D']);
    expect([rowOf(a), rowOf(c), rowOf(d)]).toEqual([before[0], before[2], before[3]]);
  });

  it('only change where the selection does, and scroll to the active one', () => {
    const [a, b] = objects as [GameObject, GameObject];
    editor.select(a);
    const others = objects.slice(2).map((object) => vi.spyOn(rowOf(object), 'setAttribute'));
    scrolled.length = 0;
    editor.select(b);
    expect(rowOf(a).getAttribute('aria-selected')).toBe('false');
    expect(rowOf(b).className).toBe('tree-row selected');
    expect(scrolled).toEqual(['B']);
    for (const other of others) expect(other).not.toHaveBeenCalled();
  });

  it('get their name back when renaming is cancelled, or ends with the same name', () => {
    for (const key of ['Escape', 'Enter']) {
      editor.select(objects[1]!);
      panel.renameSelected();
      const field = panel.element.querySelector<HTMLInputElement>('.inline-rename')!;
      if (key === 'Escape') field.value = 'Other';
      field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      expect(panel.element.querySelector('.inline-rename')).toBeNull();
      expect(names()).toEqual(['A', 'B', 'C', 'D']);
    }
  });

  it('stay under the mouse when a click ends renaming, so that it selects one', async () => {
    const [a, b] = objects as [GameObject, GameObject];
    editor.select(a);
    panel.renameSelected();
    const field = panel.element.querySelector<HTMLInputElement>('.inline-rename')!;
    field.value = 'Other';
    const row = rowOf(b);
    field.dispatchEvent(new FocusEvent('blur')); // pressing the mouse, before the click
    await update();
    expect(names()).toEqual(['Other', 'B', 'C', 'D']);
    expect(rowOf(b)).toBe(row);
    row.click();
    expect(editor.selection).toEqual([b]);
  });

  it('follow the next search, also when the same objects are listed', async () => {
    const [a, b] = objects as [GameObject, GameObject];
    editor.reparent([b], a);
    await update();
    search(panel, 'b');
    expect(rowOf(a).classList.contains('context')).toBe(true);
    editor.rename(b, 'BA');
    await update();
    search(panel, 'a');
    expect(rowOf(a).classList.contains('context')).toBe(false);
  });

  it('name the prefab that they open, also after its file got another name', async () => {
    const [a] = objects as [GameObject];
    editor.prefabs.create(a, 'prefabs');
    await update();
    const title = (): string => rowOf(a).querySelector<HTMLElement>('.tree-open')!.title;
    expect(title()).toBe('Open A in prefab mode');
    const { contents } = editor.library.prefabFile(editor.prefabs.prefabOf(a)!);
    editor.prefabs.load([{ path: 'prefabs/Other.prefab.json', contents }]);
    await update();
    expect(title()).toBe('Open Other in prefab mode');
  });

  it('go in the order of the tree with the arrow keys, also after some have moved', async () => {
    const [a, b] = objects as [GameObject, GameObject];
    editor.reparent([a], b);
    await update();
    editor.select(b);
    const order: string[] = [];
    for (let i = 0; i < 3; i++) {
      panel.handleNavigation(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
      order.push(editor.activeObject!.name);
    }
    expect(order).toEqual(['A', 'C', 'D']);
  });
});

/** Edits the scene at random and compares the panel with a new one. Returns the classes of its rows. */
async function editAtRandom(seed: number, steps: number): Promise<Set<string>> {
  const random = (below: number): number => (seed = (seed * 48271) % 2147483647) % below;
  const all = (): GameObject[] => [...editor.scene.objects()];
  const any = (): GameObject => all()[random(all().length)]!;
  for (let i = 0; i < 4; i++) editor.createEmpty({ parent: i % 2 ? editor.activeObject : null });
  editor.prefabs.create(editor.createEmpty({ parent: null }), 'prefabs');

  const edits: Record<string, () => void> = {
    add: () => void editor.createEmpty({ parent: random(2) ? any() : null }),
    mesh: () => void editor.createMesh('builtin:cube', { parent: any() }),
    duplicate: () => void editor.duplicate([any()]),
    delete: () => {
      if (all().length > 8) editor.delete([any()]);
    },
    rename: () => editor.rename(any(), `Name ${random(50)}`),
    move: () => {
      const [object, target] = [any(), any()];
      if (object.contains(target)) return;
      if (random(2)) editor.reparent([object], target);
      else editor.reparent([object], target.parent, { object: target, place: 'before' });
    },
    component: () => {
      const object = any();
      const light = object.getComponent(LightComponent);
      if (light) editor.removeComponent(object, light);
      else editor.addComponent(object, new LightComponent());
    },
    prefab: () => {
      const object = any();
      if (!object.prefabLink) editor.prefabs.create(object, 'prefabs');
    },
    color: () => editor.setHierarchyColor([any()], random(3) ? 'red' : null),
    enable: () => editor.setEnabled([any()], random(2) === 0),
    hide: () => editor.setHidden([any()], random(3) > 0),
    select: () => editor.setSelection([any(), any()]),
    collapse: () => {
      const carets = panel.element.querySelectorAll('.tree .tree-caret:not(.empty) svg');
      const click = new MouseEvent('click', { bubbles: true });
      carets[random(carets.length || 1)]?.dispatchEvent(click);
    },
    search: () => search(panel, ['name', 'light', 'nothing like this'][random(3)]!),
    undo: () => editor.undo(),
    redo: () => editor.redo(),
  };
  const kinds = Object.keys(edits);
  const seen = new Set<string>();
  const query = panel.element.querySelector<HTMLInputElement>('.hierarchy-search')!;
  for (let step = 0; step < steps; step++) {
    const kind = kinds[random(kinds.length)]!;
    edits[kind]!();
    if (random(4) === 0) continue; // several edits before it draws
    await update();
    const fresh = new HierarchyPanel(editor);
    fresh.collapsedObjects = panel.collapsedObjects;
    search(fresh, query.value);
    await update();
    const [kept, made] = [panel, fresh].map((of) => of.element.querySelector('.tree')!);
    expect(contentsOf(kept!), `after "${kind}", step ${step}`).toEqual(contentsOf(made!));
    for (const row of kept!.children) for (const name of row.classList) seen.add(name);
    if (query.value && random(2)) search(panel, '');
  }
  return seen;
}

it('shows the same as a new Hierarchy, whatever was edited before', async () => {
  const seen = new Set<string>();
  for (const seed of [3, 14, 15, 92, 65]) {
    editor = new Editor();
    panel = new HierarchyPanel(editor);
    for (const name of await editAtRandom(seed, 60)) seen.add(name);
  }
  // It came across what rows can show.
  const shown = ['colored', 'context', 'off', 'overridden', 'prefab', 'selected', 'tree-empty'];
  expect([...seen].sort()).toEqual([...shown, 'tree-row'].sort());
}, 90_000); // it draws hundreds of times, which is slow on a busy computer
