// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Editor } from '../core/editor';
import { closeContextMenu } from './context-menu';
import { showSceneMenu } from './scene-menu';

let editor: Editor;

beforeEach(() => {
  editor = new Editor();
});

afterEach(closeContextMenu);

const labels = (): (string | null)[] =>
  [...document.querySelectorAll('.menu-item .menu-label')].map((e) => e.textContent);

function choose(label: string): void {
  const items = [...document.querySelectorAll<HTMLElement>('.menu-item')];
  items.find((i) => i.querySelector('.menu-label')?.textContent === label)?.click();
}

describe('scene view menu', () => {
  it('lists what can be done with the selected objects', () => {
    editor.createEmpty();
    showSceneMenu(editor, null, 10, 10);
    expect(labels()).toEqual(['Copy', 'Paste', 'Duplicate', 'Duplicate Linked', 'Transform']);
  });

  it('copies and pastes the selection', () => {
    const object = editor.createEmpty();
    showSceneMenu(editor, null, 10, 10);
    choose('Copy');
    showSceneMenu(editor, null, 10, 10);
    choose('Paste');
    const objects = [...editor.scene.objects()];
    expect(objects).toHaveLength(2);
    expect(objects[0]).toBe(object);
    expect(editor.activeObject).toBe(objects[1]);
  });

  it('duplicates the selection', () => {
    const object = editor.createEmpty();
    showSceneMenu(editor, null, 10, 10);
    choose('Duplicate');
    expect([...editor.scene.objects()]).toHaveLength(2);
    expect(editor.activeObject).not.toBe(object);
  });

  it('duplicates linked: both become instances of one new prefab', () => {
    const object = editor.createEmpty();
    showSceneMenu(editor, null, 10, 10);
    choose('Duplicate Linked');
    const [first, second] = [...editor.scene.objects()];
    const prefab = editor.prefabs.prefabOf(object);
    expect(prefab).toBeDefined();
    expect(first).toBe(object);
    expect(second && editor.prefabs.prefabOf(second)).toBe(prefab);
    expect(editor.activeObject).toBe(second);

    // Another duplicate reuses the prefab.
    showSceneMenu(editor, null, 10, 10);
    choose('Duplicate Linked');
    expect(editor.library.prefabs.all).toHaveLength(1);
    expect([...editor.scene.objects()]).toHaveLength(3);
  });

  it('undoes a linked duplicate in one step', () => {
    const object = editor.createEmpty();
    showSceneMenu(editor, null, 10, 10);
    choose('Duplicate Linked');
    editor.history.undo();
    expect([...editor.scene.objects()]).toEqual([object]);
    expect(object.prefabLink).toBeNull();
  });
});
