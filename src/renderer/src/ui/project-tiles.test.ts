// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toProjectPath, type FileInfo, type ProjectFile } from '../../../shared/project';
import type { SpriteData } from '../../../shared/sprites';
import { Editor } from '../core/editor';
import { contentsOf } from './kept-elements.test-helpers';
import type { FileActions } from './project-controller';
import { ProjectPanel } from './project-panel';

let editor: Editor;
let panel: ProjectPanel;
const files = {} as FileActions; // only that files can be changed matters here

const file = (path: string, modified = 0): FileInfo => ({
  path: toProjectPath(path),
  size: 10,
  modified,
});
const material = (path: string): ProjectFile => ({
  path,
  contents: JSON.stringify({ format: 'easel-material', version: 1, color: [1, 0, 0] }),
});
const show = (all: FileInfo[], documents: ProjectFile[] = [], folders: string[] = []): void =>
  void editor.library.setContents({ scripts: [], assets: [], folders, files: all, documents });
const grid = (of = panel): HTMLElement => of.element.querySelector<HTMLElement>('.asset-grid')!;
const tile = (name: string): HTMLElement =>
  [...grid().querySelectorAll<HTMLElement>('.asset-tile')].find((e) => e.textContent === name)!;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn(); // jsdom has no layout
  editor = new Editor();
  panel = new ProjectPanel(editor, files);
  panel.view = { ...panel.view, openFolder: 'folder:' };
  document.body.replaceChildren(panel.element);
  show([file('a.txt'), file('b.png'), file('c.txt')]);
});

describe('the tiles of the Project panel', () => {
  it('stay when a file is added, changed or deleted, with the focus and the selection', () => {
    const [a, b] = [tile('a.txt'), tile('b.png')];
    b.click();
    b.focus();
    show([file('a.txt', 5), file('aa.txt'), file('b.png')]);
    expect([...grid().children].map((e) => e.textContent)).toContain('aa.txt');
    expect([tile('a.txt'), tile('b.png'), tile('c.txt')]).toEqual([a, b, undefined]);
    expect(document.activeElement).toBe(b);
    expect(b.classList.contains('selected')).toBe(true);
    // The keys go on working without the selected file too.
    show([file('a.txt')]);
    expect(document.activeElement).toBe(panel.element);
  });

  it('open what their file is now', () => {
    const openScene = vi.fn(() => Promise.resolve());
    files.openScene = openScene;
    show([file('Level.scene.json')]);
    const level = tile('Level');
    show([file('Level.scene.json', 9)]);
    expect(tile('Level')).toBe(level);
    level
      .querySelector('.asset-name')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(openScene).toHaveBeenCalledExactlyOnceWith('public/Level.scene.json');
  });

  it('get their name back when renaming is cancelled', () => {
    tile('c.txt').click();
    panel.renameSelected();
    const field = grid().querySelector('.inline-rename')!;
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(grid().querySelector('.inline-rename')).toBeNull();
    expect(tile('c.txt').draggable).toBe(true);
  });

  it('look like those of a new panel, whatever was changed before', () => {
    let seed = 5;
    const random = (below: number): number => (seed = (seed * 48271) % 2147483647) % below;
    const kinds = ['txt', 'png', 'material.json', 'mesh.glb', 'scene.json', 'graph.json', 'js'];
    const paths = kinds.flatMap((kind) => ['a', 'b', 'c'].map((name) => `${name}.${kind}`));
    const base = editor.prefabs.create(editor.createEmpty({ parent: null }), '');
    const variant = editor.prefabs.createVariantOf(base, '');
    const prefabs = [base, variant].map((prefab) => editor.library.prefabFile(prefab));
    for (let step = 0; step < 80; step++) {
      const listed = paths.filter(() => random(3) > 0);
      // A material can only be dragged onto objects once it was read.
      const read = listed.filter((path) => path.endsWith('.material.json') && random(2));
      const folders = ['one', 'two'].filter(() => random(2));
      show(
        listed.map((path) => file(path, random(3))),
        read.map(material),
        folders,
      );
      editor.prefabs.load(prefabs.filter(() => random(3) > 0));
      const field = panel.element.querySelector<HTMLInputElement>('.project-search')!;
      field.value = random(4) ? '' : ['a', 'cu', 'nothing'][random(3)]!;
      field.dispatchEvent(new Event('input'));
      const fresh = new ProjectPanel(editor, files);
      fresh.view = panel.view;
      const typed = fresh.element.querySelector<HTMLInputElement>('.project-search')!;
      typed.value = field.value;
      typed.dispatchEvent(new Event('input'));
      expect(contentsOf(grid()), `step ${step}`).toEqual(contentsOf(grid(fresh)));
      fresh.dispose();
    }
  });

  it('follow the frames of sprites, when one of them can be chosen', () => {
    const sprite = (x: number): ProjectFile => {
      const frame = (name: string, at: number) => ({
        name,
        rect: [at, 0, 8, 8],
        pivot: [0.5, 0.5],
      });
      const data = { texture: 'sheet.png', frames: [frame('one', x), frame('two', 8)] };
      const { format, version } = { format: 'easel-sprite', version: 1 };
      return { path: 'hero.sprite.json', contents: JSON.stringify({ format, version, ...data }) };
    };
    const choose = vi.fn();
    const picker = new ProjectPanel(editor, undefined, undefined, {
      types: ['sprite'],
      pieces: true,
      choose,
    });
    picker.view = { ...picker.view, openFolder: 'folder:' };
    const all = [file('hero.sprite.json'), file('sheet.png')];
    show(all, [sprite(0)]);
    const pictures = (): string[] =>
      [...grid(picker).querySelectorAll('.piece-picture')].map((e) => e.innerHTML);
    const [one, two] = pictures();
    const kept = grid(picker).lastElementChild;
    expect(pictures()).toHaveLength(2);
    show(all, [sprite(4)]);
    expect(pictures()[0]).not.toBe(one);
    expect(pictures()[1]).toBe(two);
    expect(grid(picker).lastElementChild).toBe(kept);
    show([file('hero.sprite.json'), file('sheet.png', 3)], [sprite(4)]);
    expect(pictures()[1]).not.toBe(two); // the image is another one
    // Choosing gives the frame as it is now.
    grid(picker)
      .querySelector('.piece-picture')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const { frame } = choose.mock.calls[0]![0] as { frame: SpriteData['frames'][number] };
    expect(frame.rect[0]).toBe(4);
  });
});
