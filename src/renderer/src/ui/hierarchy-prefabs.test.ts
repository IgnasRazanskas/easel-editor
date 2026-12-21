// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { CameraComponent } from '../core/components/camera';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { HierarchyPanel } from './hierarchy-panel';

let editor: Editor;
let hierarchy: HTMLElement;
/** An instance of a prefab: `Parent` with a child that has a camera. */
let parent: GameObject;
let child: GameObject;

beforeEach(() => {
  // jsdom does not implement it.
  Element.prototype.scrollIntoView = () => undefined;
  editor = new Editor();
  hierarchy = new HierarchyPanel(editor).element;
  document.body.replaceChildren(hierarchy);
  parent = editor.createEmpty();
  editor.rename(parent, 'Parent');
  child = editor.createEmpty({ parent });
  editor.rename(child, 'Child');
  editor.addComponent(child, new CameraComponent());
  editor.prefabs.create(parent, 'prefabs');
});

/** The Hierarchy marks overrides after all changes of an edit. */
const update = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

const bold = (): (string | null | undefined)[] =>
  [...hierarchy.querySelectorAll('.tree-row.overridden')].map(
    (row) => row.querySelector('.tree-label')?.textContent,
  );

describe('prefab instances in the Hierarchy', () => {
  it('makes an object with a changed value bold, until it is undone', async () => {
    await update();
    expect(bold()).toEqual([]);

    editor.history.transact('Edit', () =>
      child.getComponent(CameraComponent)?.setProperties({ fov: 30 }),
    );
    await update();
    expect(bold()).toEqual(['Child']);

    editor.undo();
    await update();
    expect(bold()).toEqual([]);
  });

  it('ignores the name and position of the instance, but not the names inside it', async () => {
    editor.rename(parent, 'Renamed');
    parent.transform.setPosition([1, 2, 3]);
    await update();
    expect(bold()).toEqual([]);

    editor.rename(child, 'Other');
    await update();
    expect(bold()).toEqual(['Other']);
  });

  it('marks added objects, and the parent of removed ones', async () => {
    const added = editor.createEmpty({ parent });
    editor.rename(added, 'Added');
    await update();
    expect(bold()).toEqual(['Added']);

    editor.setSelection([child]);
    editor.deleteSelection();
    await update();
    expect(bold()).toEqual(['Parent', 'Added']);
  });

  it('is no longer bold once the changes are applied', async () => {
    editor.rename(child, 'Other');
    await update();
    editor.prefabs.apply(parent);
    await update();
    expect(bold()).toEqual([]);
  });
});

describe('prefab mode in the Hierarchy', () => {
  const labels = (): (string | null)[] =>
    [...hierarchy.querySelectorAll('.tree .tree-label')].map((label) => label.textContent);
  const header = (): string | null | undefined =>
    hierarchy.querySelector('.scene-row .tree-label')?.textContent;
  const click = (selector: string): void => hierarchy.querySelector<HTMLElement>(selector)!.click();

  it('opens the prefab of an instance with the arrow at the end of its row', async () => {
    editor.rename(child, 'Changed');
    await update();
    expect(hierarchy.querySelectorAll('.tree-open')).toHaveLength(1);
    click('.tree-open');
    await update();
    expect(editor.focus?.instance).toBe(parent);
    // The prefab's own values, not the instance's.
    expect(labels()).toEqual(['Parent', 'Child']);
    expect(header()).toBe('Parent');
    expect(hierarchy.querySelectorAll('.tree-open')).toHaveLength(0);

    editor.rename(editor.focus!.root.children[0]!, 'Edited');
    await update();
    expect(labels()).toEqual(['Parent', 'Edited']);
    expect(header()).toBe('Parent*');

    click('.tree-back');
    await update();
    expect(editor.focus).toBeNull();
    expect(labels()).toEqual(['Parent', 'Changed']);
    expect(hierarchy.querySelector('.tree-back')).toBeNull();
  });

  it('shows the scene as it was collapsed once prefab mode is left', async () => {
    click('.tree-caret:not(.empty)');
    expect(labels()).toEqual(['Parent']);
    click('.tree-open');
    await update();
    expect(labels()).toEqual(['Parent', 'Child']);

    editor.closePrefab();
    await update();
    expect(labels()).toEqual(['Parent']);
  });
});
