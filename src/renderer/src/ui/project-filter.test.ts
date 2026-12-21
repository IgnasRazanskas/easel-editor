// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toProjectPath } from '../../../shared/project';
import { Editor } from '../core/editor';
import { DEFAULT_PANEL_VIEW, ProjectPanel } from './project-panel';

let editor: Editor;

const file = (path: string) => ({ path: toProjectPath(path), size: 10, modified: 0 });

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn(); // jsdom has no layout
  editor = new Editor();
  editor.library.setContents({
    scripts: [{ name: 'walk', path: toProjectPath('src/scripts/walk.mjs'), attributes: [] }],
    assets: [],
    folders: ['enemies', 'sounds'],
    files: [
      file('enemies/skin.png'),
      file('enemies/grunt.mesh.glb'),
      file('hero.sprite.json'),
      file('sounds/hit.ogg'),
      file('sounds/hit.txt'),
      file('src/scripts/walk.mjs'),
    ],
  });
});

/** A panel in the document, with helpers to look at and use it. */
function show(panel: ProjectPanel) {
  document.body.replaceChildren(panel.element);
  const all = <T extends HTMLElement>(selector: string): T[] => [
    ...panel.element.querySelectorAll<T>(selector),
  ];
  const one = <T extends HTMLElement>(selector: string): T =>
    panel.element.querySelector<T>(selector)!;
  return {
    tiles: () => all('.asset-tile').map((tile) => tile.textContent),
    tile: (name: string) => all('.asset-tile').find((tile) => tile.textContent === name)!,
    folder: (name: string) =>
      all('.project-folders .tree-row').find((r) => r.textContent === name)!,
    breadcrumb: () => one('.breadcrumb').textContent,
    grid: () => one('.asset-grid').textContent,
    values: () => all<HTMLOptionElement>('.project-filter option').map((o) => o.value),
    type: (value: string) => {
      const select = one<HTMLSelectElement>('.project-filter');
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    },
    search: (text: string) => {
      const field = one<HTMLInputElement>('.project-search');
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    },
    filterValue: () => one<HTMLSelectElement>('.project-filter').value,
  };
}

describe('type filter in the Project panel', () => {
  it('lists every kind of file there is a filter for', () => {
    const view = show(new ProjectPanel(editor));
    expect(view.values().slice(0, 4)).toEqual(['', 'prefab', 'mesh', 'sprite']);
    expect(view.values()).toContain('audio');
  });

  it('lists one kind from all folders without a word to search for', () => {
    const view = show(new ProjectPanel(editor));
    view.type('texture');
    expect(view.tiles()).toEqual(['skin.png']);
    expect(view.breadcrumb()).toBe('Search: 1 result');
    view.type('audio');
    expect(view.tiles()).toEqual(['hit.ogg']);
    view.type('script');
    expect(view.tiles()).toEqual(['walk.mjs']);
    view.type('sprite');
    expect(view.tiles()).toEqual(['hero']);
    view.type('mesh');
    expect(view.tiles()).toContain('grunt');
    expect(view.tiles()).toContain('Cube');
    expect(view.tiles()).not.toContain('skin.png');
  });

  it('is limited further by the words of the search', () => {
    const view = show(new ProjectPanel(editor));
    view.type('mesh');
    view.search('gru');
    expect(view.tiles()).toEqual(['grunt']);
    view.type('texture');
    expect(view.tiles()).toEqual([]);
    expect(view.grid()).toBe('Nothing is named like “gru”');
  });

  it('says so when there is nothing of a type', () => {
    const view = show(new ProjectPanel(editor));
    view.type('font');
    expect(view.grid()).toBe('Nothing of this type in the project');
  });

  it('is left when a folder is opened', () => {
    const view = show(new ProjectPanel(editor));
    view.type('audio');
    view.folder('sounds').click();
    expect(view.filterValue()).toBe('');
    expect(view.tiles()).toEqual(['hit.ogg', 'hit.txt']);
  });
});

describe('the Project panel as a picker', () => {
  let chosen: string[];
  let picker: ProjectPanel;
  let view: ReturnType<typeof show>;

  beforeEach(() => {
    chosen = [];
    picker = new ProjectPanel(editor, undefined, undefined, {
      types: ['prefab', 'mesh', 'sprite'],
      choose: (entry) => chosen.push(entry.name),
    });
    picker.view = { ...DEFAULT_PANEL_VIEW, openFolder: 'folder:' };
    view = show(picker);
  });

  it('lists the things it can choose, and the folders to look in', () => {
    expect(view.tiles()).toEqual(['enemies', 'scripts', 'sounds', 'src', 'hero']);
    view.tile('enemies').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(view.tiles()).toEqual(['grunt']);
    expect(chosen).toEqual([]);
  });

  it('offers only its own types, and searches only those', () => {
    expect(view.values()).toEqual(['', 'prefab', 'mesh', 'sprite']);
    view.search('S');
    // No folders, no textures, no scripts: only meshes and sprites.
    expect(view.tiles()).toEqual(['Capsule', 'Sphere', 'Torus']);
    view.search('');
    view.type('sprite');
    expect(view.tiles()).toEqual(['hero']);
  });

  it('chooses an entry that is double-clicked, and enables choosing the selected one', () => {
    expect(picker.chosen).toBeUndefined();
    view.tile('hero').click();
    expect(picker.chosen?.name).toBe('hero');
    view.tile('hero').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(chosen).toEqual(['hero']);
    view.tile('enemies').click();
    expect(picker.chosen).toBeUndefined(); // a folder is not chosen
  });

  it('leaves the Inspector, the files and the context menu alone', () => {
    editor.select(editor.createEmpty());
    expect(editor.inspected).toBe('objects');
    view.tile('hero').click();
    expect(editor.inspected).toBe('objects');
    expect(view.tile('hero').draggable).toBe(false);
    view
      .tile('hero')
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(document.querySelector('.menu-item')).toBeNull();
  });

  it('stops following the project when it is disposed', () => {
    picker.dispose();
    editor.library.setContents({ scripts: [], assets: [], folders: [], files: [] });
    expect(view.tiles()).toEqual(['enemies', 'scripts', 'sounds', 'src', 'hero']);
  });
});
