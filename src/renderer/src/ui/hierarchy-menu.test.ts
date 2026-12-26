// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import { closeContextMenu } from './context-menu';
import { HierarchyPanel } from './hierarchy-panel';

let editor: Editor;
let panel: HierarchyPanel;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined; // jsdom does not implement it
  editor = new Editor();
  panel = new HierarchyPanel(editor);
  document.body.replaceChildren(panel.element);
});

afterEach(closeContextMenu);

const labels = (): (string | null)[] =>
  [...document.querySelectorAll('.menu-item .menu-label')].map((e) => e.textContent);

function choose(label: string): void {
  panel.showMenu(10, 10);
  const items = [...document.querySelectorAll<HTMLElement>('.menu-item')];
  items.find((i) => i.querySelector('.menu-label')?.textContent === label)!.click();
}

const rightClick = (selector: string): void => {
  const click = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  panel.element.querySelector(selector)!.dispatchEvent(click);
};

describe('the menu shown from the scene view', () => {
  it('is that of the row of the selected object', async () => {
    const object = editor.createEmpty();
    await Promise.resolve();
    panel.showMenu(10, 10);
    const shown = labels();
    expect(shown).toEqual(expect.arrayContaining(['Create Empty', 'Cut', 'Delete', 'Expand All']));
    rightClick(`[data-id="${object.id}"]`);
    expect(labels()).toEqual(shown);
  });

  it('is that of the scene without a selection', () => {
    editor.createEmpty();
    editor.select(null);
    panel.showMenu(10, 10);
    const shown = labels();
    expect(shown).toEqual(expect.arrayContaining(['Create Empty', 'Paste', 'Collapse All']));
    expect(shown).not.toContain('Delete');
    rightClick('.scene-row');
    expect(labels()).toEqual(shown);
  });

  it('renames an object whose row is not shown', async () => {
    const parent = editor.createEmpty({ parent: null });
    const child = editor.createEmpty({ parent });
    await Promise.resolve();
    panel.collapsedObjects = [parent.id];
    const revealed = vi.fn();
    panel.events.on('reveal-requested', revealed);
    editor.select(child);
    choose('Rename');
    expect(revealed).toHaveBeenCalledOnce();
    expect(panel.element.querySelector(`[data-id="${child.id}"] input`)).not.toBeNull();
  });
});

describe('Duplicate Linked', () => {
  it('makes both instances of one new prefab', () => {
    const object = editor.createEmpty();
    choose('Duplicate Linked');
    const [first, second] = [...editor.scene.objects()];
    const prefab = editor.prefabs.prefabOf(object);
    expect(prefab).toBeDefined();
    expect(first).toBe(object);
    expect(second && editor.prefabs.prefabOf(second)).toBe(prefab);
    expect(editor.activeObject).toBe(second);

    // Another duplicate reuses the prefab.
    choose('Duplicate Linked');
    expect(editor.library.prefabs.all).toHaveLength(1);
    expect([...editor.scene.objects()]).toHaveLength(3);
  });

  it('is undone in one step', () => {
    const object = editor.createEmpty();
    choose('Duplicate Linked');
    editor.history.undo();
    expect([...editor.scene.objects()]).toEqual([object]);
    expect(object.prefabLink).toBeNull();
  });
});
