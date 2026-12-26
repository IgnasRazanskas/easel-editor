// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { closeContextMenu } from './context-menu';
import { HierarchyPanel } from './hierarchy-panel';

let editor: Editor;
let panel: HierarchyPanel;
let level: GameObject;
let enemies: GameObject;
let boss: GameObject;
let props: GameObject;
let crate: GameObject;

beforeEach(async () => {
  Element.prototype.scrollIntoView = () => undefined; // jsdom does not implement it
  closeContextMenu();
  editor = new Editor();
  panel = new HierarchyPanel(editor);
  document.body.replaceChildren(panel.element);
  level = editor.createEmpty({ parent: null });
  enemies = editor.createEmpty({ parent: level });
  boss = editor.createEmpty({ parent: enemies });
  props = editor.createEmpty({ parent: null });
  crate = editor.createEmpty({ parent: props });
  await Promise.resolve();
});

const shown = (): (string | undefined)[] =>
  [...panel.element.querySelectorAll<HTMLElement>('.tree .tree-row')].map((r) => r.dataset['id']);
const ids = (...objects: GameObject[]): string[] => objects.map((object) => object.id);

function openMenu(selector: string): void {
  panel.element
    .querySelector(selector)!
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
}

const menuItem = (label: string): HTMLElement =>
  [...document.querySelectorAll<HTMLElement>('.menu-item')].find(
    (item) => item.querySelector('.menu-label')!.textContent === label,
  )!;

const isDisabled = (label: string): boolean => menuItem(label).classList.contains('disabled');

function choose(selector: string, label: string): void {
  openMenu(selector);
  menuItem(label).click();
}

it('collapses and expands an object with everything inside it', () => {
  const changed = vi.fn();
  panel.events.on('collapsed-changed', changed);
  const row = `[data-id="${level.id}"]`;
  choose(row, 'Collapse All');
  expect(shown()).toEqual(ids(level, props, crate));
  expect(panel.collapsedObjects.sort()).toEqual(ids(level, enemies).sort());
  expect(changed).toHaveBeenCalledTimes(1);
  choose(row, 'Expand All');
  expect(shown()).toEqual(ids(level, enemies, boss, props, crate));
});

it('collapses and expands the whole scene from its row at the top', () => {
  choose('.scene-row', 'Collapse All');
  expect(shown()).toEqual(ids(level, props));
  choose('.scene-row', 'Expand All');
  expect(shown()).toEqual(ids(level, enemies, boss, props, crate));
});

it('expands only what a picked object is inside', () => {
  choose('.scene-row', 'Collapse All');
  const changed = vi.fn();
  panel.events.on('collapsed-changed', changed);
  editor.select(boss);
  expect(shown()).toEqual(ids(level, props));
  panel.expandTo([boss]);
  expect(shown()).toEqual(ids(level, enemies, boss, props));
  const row = panel.element.querySelector(`[data-id="${boss.id}"]`)!;
  expect(row.getAttribute('aria-selected')).toBe('true');
  expect(changed).toHaveBeenCalledTimes(1);
});

it('offers only what would change something', () => {
  openMenu('.scene-row');
  expect(isDisabled('Expand All')).toBe(true);
  expect(isDisabled('Collapse All')).toBe(false);
  openMenu(`[data-id="${crate.id}"]`);
  expect(isDisabled('Collapse All')).toBe(true);
});
