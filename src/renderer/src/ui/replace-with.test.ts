// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { BUILTIN_MESHES } from '../../../shared/builtin-assets';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { Editor } from '../core/editor';
import { closeContextMenu } from './context-menu';
import { HierarchyPanel } from './hierarchy-panel';
import type { ProjectEntry } from './project-entries';
import { replaceableObjects, replaceObjectsWith } from './replace-with';

let editor: Editor;

beforeEach(() => {
  closeContextMenu();
  Element.prototype.scrollIntoView = () => undefined; // jsdom does not implement it
  editor = new Editor();
});

const mesh = BUILTIN_MESHES.find((m) => m.ref === 'builtin:cube')!;
const cube: ProjectEntry = { key: mesh.ref, name: mesh.name, kind: 'mesh', mesh };

/** The names of the objects in hierarchy order, children indented with a dash. */
const names = (): string[] =>
  [...editor.scene.objects()].map((o) => '-'.repeat(o.parent ? 1 : 0) + o.name);

describe('replacing objects', () => {
  it('keeps the parent, the place among siblings and the local transform', () => {
    const parent = editor.createEmpty();
    editor.rename(parent, 'Parent');
    const first = editor.createEmpty({ parent });
    const old = editor.createEmpty({ parent });
    const last = editor.createEmpty({ parent });
    editor.rename(first, 'First');
    editor.rename(old, 'Old');
    editor.rename(last, 'Last');
    old.transform.set({ position: [1, 2, 3], rotation: [10, 20, 30], scale: [2, 2, 2] });
    editor.createEmpty({ parent: old });

    const [replacement] = replaceObjectsWith(editor, [old], cube);
    expect(replacement?.getComponent(MeshRendererComponent)?.mesh).toBe('builtin:cube');
    expect(parent.children.map((c) => c.name)).toEqual(['First', 'Cube', 'Last']);
    expect(replacement?.transform.position).toEqual([1, 2, 3]);
    expect(replacement?.transform.rotation).toEqual([10, 20, 30]);
    expect(replacement?.transform.scale).toEqual([2, 2, 2]);
    expect(names()).toEqual(['Parent', '-First', '-Cube', '-Last']);
    expect(editor.selection).toEqual([replacement]);
  });

  it('takes the name of the new object, and a number only if a sibling has it already', () => {
    const [a, b] = [editor.createEmpty(), editor.createEmpty()];
    editor.createMesh('builtin:cube');
    replaceObjectsWith(editor, [a], cube);
    replaceObjectsWith(editor, [b], cube);
    expect(names()).toEqual(['Cube (1)', 'Cube (2)', 'Cube']);
    // The object that goes does not count: its name is free for the one that takes its place.
    const [again] = replaceObjectsWith(editor, [editor.scene.roots[1]!], cube);
    expect(again?.name).toBe('Cube (2)');
    expect(names()).toEqual(['Cube (1)', 'Cube (2)', 'Cube']);
  });

  it('keeps an object switched off', () => {
    const old = editor.createEmpty();
    editor.setEnabled([old], false);
    const [replacement] = replaceObjectsWith(editor, [old], cube);
    expect(replacement?.enabled).toBe(false);
  });

  it('replaces several objects in one undo step, and an object inside another one goes with it', () => {
    const a = editor.createEmpty();
    const inside = editor.createEmpty({ parent: a });
    const b = editor.createEmpty();
    const replaced = replaceObjectsWith(editor, [a, inside, b], cube);
    expect(replaced).toHaveLength(2);
    expect(names()).toEqual(['Cube', 'Cube (1)']);
    editor.undo();
    expect([...editor.scene.objects()]).toEqual([a, inside, b]);
    expect(editor.selection).toEqual([b]);
    editor.redo();
    expect(names()).toEqual(['Cube', 'Cube (1)']);
  });

  it('replaces an object with an instance of a prefab', () => {
    const source = editor.createEmpty();
    editor.rename(source, 'Goblin');
    const prefab = editor.prefabs.create(source, 'prefabs');
    const old = editor.createEmpty();
    editor.rename(old, 'Rock');
    const entry: ProjectEntry = {
      key: prefab.path,
      name: prefab.name,
      kind: 'prefab',
      path: prefab.path,
      prefab,
    };
    const [replacement] = replaceObjectsWith(editor, [old], entry);
    expect(replacement?.prefabLink?.prefab).toBe(prefab.id);
    expect(names()).toEqual(['Goblin', 'Goblin (1)']);
  });

  it('does nothing for an entry that makes no object', () => {
    const old = editor.createEmpty();
    const script: ProjectEntry = { key: 'walk', name: 'walk', kind: 'script', scripts: [] };
    expect(replaceObjectsWith(editor, [old], script)).toEqual([]);
    expect(editor.scene.roots).toEqual([old]);
  });

  it('cannot put the open prefab inside itself, and leaves the objects as they were', () => {
    const source = editor.createEmpty();
    editor.createEmpty({ parent: source });
    const prefab = editor.prefabs.create(source, 'prefabs');
    editor.openPrefab(prefab);
    const inner = editor.scene.roots[0]!.children[0]!;
    const entry: ProjectEntry = {
      key: prefab.path,
      name: prefab.name,
      kind: 'prefab',
      path: prefab.path,
      prefab,
    };
    const before = names();
    expect(replaceObjectsWith(editor, [inner], entry)).toEqual([]);
    expect(names()).toEqual(before);
    expect(editor.scene.findById(inner.id)).toBe(inner);
  });

  it('never replaces the root of the open prefab', () => {
    const source = editor.createEmpty();
    const prefab = editor.prefabs.create(source, 'prefabs');
    editor.openPrefab(prefab);
    const root = editor.scene.roots[0]!;
    editor.select(root);
    expect(replaceableObjects(editor)).toEqual([]);
    expect(replaceObjectsWith(editor, [root], cube)).toEqual([]);
  });
});

describe('Replace With in the Hierarchy menu', () => {
  const rightClick = (id: string): void => {
    const row = document.querySelector(`[data-id="${id}"]`)!;
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  };
  const labels = (): (string | null)[] =>
    [...document.querySelectorAll('.menu-item .menu-label')].map((e) => e.textContent);

  it('is in the menu of an object, between those that duplicate and Delete', async () => {
    document.body.replaceChildren(new HierarchyPanel(editor).element);
    const object = editor.createEmpty();
    await Promise.resolve(); // the Hierarchy draws its rows after an edit
    rightClick(object.id);
    const list = labels();
    expect(list.indexOf('Replace With…')).toBe(list.indexOf('Duplicate Linked') + 1);
    expect(list.indexOf('Delete')).toBe(list.indexOf('Replace With…') + 1);
  });

  it('is not in the menu of the empty space', () => {
    document.body.replaceChildren(new HierarchyPanel(editor).element);
    document
      .querySelector('.tree-scroll')!
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(labels()).not.toContain('Replace With…');
  });
});
