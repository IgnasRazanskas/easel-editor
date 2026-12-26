// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { matchesSearch, searchWords } from '../core/object-search';
import { HierarchyPanel } from './hierarchy-panel';
import { KeptElements } from './kept-elements';

let editor: Editor;
let hierarchy: HTMLElement;
let level: GameObject;
let enemy: GameObject;
let camera: GameObject;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined; // jsdom does not implement it
  editor = new Editor();
  editor.library.setContents({
    scripts: [{ name: 'playerController', path: 'src/scripts/player.mjs', attributes: [] }],
    assets: [],
  });
  hierarchy = new HierarchyPanel(editor).element;
  document.body.replaceChildren(hierarchy);
  level = editor.createEmpty();
  editor.rename(level, 'Level');
  enemy = editor.createMesh('builtin:cube', { parent: level });
  editor.rename(enemy, 'Goblin');
  editor.addTags([enemy], ['enemy']);
  editor.addScript([enemy], 'playerController');
  camera = editor.createCamera({ parent: level });
  editor.rename(camera, 'Eye');
});

const rows = (): (string | null | undefined)[] =>
  [...hierarchy.querySelectorAll('.tree .tree-row')].map(
    (row) => row.querySelector('.tree-label')?.textContent,
  );

function search(text: string): void {
  const field = hierarchy.querySelector<HTMLInputElement>('input[aria-label="Search Hierarchy"]')!;
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('searching objects', () => {
  it('matches the name, tags, components and scripts, in any case', () => {
    const words = (text: string): boolean => matchesSearch(enemy, searchWords(text));
    expect(words('gob')).toBe(true);
    expect(words('ENEMY')).toBe(true);
    expect(words('mesh renderer')).toBe(true);
    expect(words('player controller')).toBe(true);
    expect(words('playercontroller')).toBe(true);
    expect(words('gob dragon')).toBe(false); // every word has to be found
    expect(words('camera')).toBe(false);
    expect(words('')).toBe(true);
    expect(matchesSearch(camera, searchWords('camera'))).toBe(true);
  });
});

describe('the Hierarchy search field', () => {
  it('shows everything until something is typed', () => {
    expect(rows()).toEqual(['Level', 'Goblin', 'Eye']);
  });

  it('lists the matches with the objects they are in', () => {
    search('goblin');
    expect(rows()).toEqual(['Level', 'Goblin']);
    expect(hierarchy.querySelector('.tree-row.context .tree-label')?.textContent).toBe('Level');
  });

  it('finds objects by tag, by component and by script', () => {
    search('enemy');
    expect(rows()).toEqual(['Level', 'Goblin']);
    search('camera');
    expect(rows()).toEqual(['Level', 'Eye']);
    search('player');
    expect(rows()).toEqual(['Level', 'Goblin']);
  });

  it('says so when nothing matches, and shows everything again when cleared', () => {
    search('dragon');
    expect(hierarchy.querySelector('.tree-empty')?.textContent).toBe('No objects match');
    search('');
    expect(rows()).toEqual(['Level', 'Goblin', 'Eye']);
  });

  it('clears with Escape', () => {
    search('goblin');
    const field = hierarchy.querySelector<HTMLInputElement>('input[type="search"]')!;
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(field.value).toBe('');
    expect(rows()).toEqual(['Level', 'Goblin', 'Eye']);
  });

  it('follows changes made while it is searching', async () => {
    search('enemy');
    editor.removeTag([enemy], 'enemy');
    await Promise.resolve();
    expect(rows()).toEqual([]);
    editor.addTags([camera], ['enemy']);
    await Promise.resolve();
    expect(rows()).toEqual(['Level', 'Eye']);
  });

  it('draws the rows once for an edit, however much it changes', async () => {
    await Promise.resolve();
    const draw = vi.spyOn(KeptElements.prototype, 'draw');
    editor.history.transact('Add', () => {
      for (let i = 0; i < 5; i++) editor.addTags([editor.createCamera()], ['new']);
    });
    await Promise.resolve();
    expect(rows()).toHaveLength(8);
    // Selecting a new camera does not draw them either.
    expect(draw).toHaveBeenCalledTimes(1);
  });
});
