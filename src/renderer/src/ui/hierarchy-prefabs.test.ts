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
