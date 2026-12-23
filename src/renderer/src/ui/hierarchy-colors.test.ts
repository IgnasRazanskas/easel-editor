// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { LOOK_COLORS } from '../../../shared/object-looks';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { closeContextMenu } from './context-menu';
import { HierarchyPanel } from './hierarchy-panel';

let editor: Editor;
let hierarchy: HTMLElement;
let level: GameObject;
let enemies: GameObject;
let boss: GameObject;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined; // jsdom does not implement it
  closeContextMenu();
  editor = new Editor();
  hierarchy = new HierarchyPanel(editor).element;
  document.body.replaceChildren(hierarchy);
  level = editor.createEmpty();
  enemies = editor.createEmpty({ parent: level });
  boss = editor.createEmpty({ parent: enemies });
});

const row = (object: GameObject): HTMLElement =>
  hierarchy.querySelector(`[data-id="${object.id}"]`)!;

/** The colors of the rows, once the tree has caught up. */
async function colors(...objects: GameObject[]): Promise<(string | null)[]> {
  await Promise.resolve();
  return objects.map((object) => {
    const { classList, style } = row(object);
    return classList.contains('colored') ? style.getPropertyValue('--row-color') : null;
  });
}

const menuItem = (label: string): HTMLElement =>
  [...document.querySelectorAll<HTMLElement>('.menu-item')].find(
    (item) => item.querySelector('.menu-label')!.textContent === label,
  )!;

function openColors(object: GameObject): void {
  row(object).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  menuItem('Color').dispatchEvent(new Event('pointerenter'));
}

describe('colors of rows', () => {
  it('go to everything inside, up to what has a color of its own', async () => {
    const { red, blue } = LOOK_COLORS;
    editor.setHierarchyColor([level], 'red');
    expect(await colors(level, enemies, boss)).toEqual([red, red, red]);
    editor.setHierarchyColor([enemies], 'blue');
    expect(await colors(level, enemies, boss)).toEqual([red, blue, blue]);
    editor.reparent([boss], null);
    expect(await colors(boss)).toEqual([null]);
    editor.undo();
    editor.undo();
    expect(await colors(level, enemies, boss)).toEqual([red, red, red]);
  });

  it('are chosen for the selection with a right-click', async () => {
    const other = editor.createEmpty();
    editor.setSelection([level, other]);
    openColors(level);
    menuItem('Green').click();
    expect([level.hierarchyColor, other.hierarchyColor]).toEqual(['green', 'green']);
    await colors();

    openColors(level);
    const checks = (label: string) => menuItem(label).querySelectorAll('.menu-icon path').length;
    expect([checks('Green'), checks('No Color'), checks('Red')]).toEqual([1, 0, 0]);
    menuItem('No Color').click();
    expect(await colors(level, other)).toEqual([null, null]);

    // The color of the parent is not its own.
    editor.setHierarchyColor([level], 'red');
    await colors();
    openColors(enemies);
    expect([checks('No Color'), checks('Red')]).toEqual([1, 0]);
  });

  it('show while searching, also when the object with the color is not a match', async () => {
    editor.rename(boss, 'Boss');
    editor.setHierarchyColor([level], 'teal');
    const search = hierarchy.querySelector<HTMLInputElement>('.hierarchy-search')!;
    search.value = 'boss';
    search.dispatchEvent(new Event('input'));
    expect(await colors(boss)).toEqual([LOOK_COLORS.teal]);
  });
});
