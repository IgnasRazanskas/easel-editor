import { describe, expect, it, vi } from 'vitest';
import { materialToJson } from '../../../shared/materials';
import type { TextureSettingsByPath } from '../../../shared/texture-settings';
import { Editor } from './editor';

const wood = { path: 'Wood.material.json', contents: materialToJson({ gloss: 0.2 }) };

function editorWithWood() {
  const editor = new Editor();
  const { library } = editor;
  library.setContents({ scripts: [], assets: [], documents: [wood] });
  const changed = vi.fn();
  const edited = vi.fn<(path: string, gloss: number) => void>();
  library.materials.events.on('changed', changed);
  library.materials.events.on('edited', ({ path, data }) => edited(path, data.gloss));
  const gloss = (path = wood.path) => library.materials.get(path)?.gloss;
  const setGloss = (value: number): void =>
    editor.history.transact('Edit Gloss', () =>
      library.materials.change(wood.path, { gloss: value }, editor.history),
    );
  return { editor, library, changed, edited, gloss, setGloss };
}

describe('documents of the project', () => {
  it('are changed with undo, and say which files to write', () => {
    const { editor, changed, edited, gloss, setGloss } = editorWithWood();
    setGloss(0.7);
    setGloss(0.7); // changes nothing
    expect(gloss()).toBe(0.7);
    editor.undo();
    expect(gloss()).toBe(0.2);
    editor.redo();
    expect(gloss()).toBe(0.7);
    expect(edited.mock.calls).toEqual([
      [wood.path, 0.7],
      [wood.path, 0.2],
      [wood.path, 0.7],
    ]);
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it('stay as they are in a downloaded version of a package, and say why', () => {
    const path = '__packages/woods/assets/Wood.material.json';
    const item = { name: 'woods', folder: 'C:/woods', linked: true, available: true };
    const { library, history } = new Editor();
    const refused = vi.fn();
    library.materials.events.on('refused', refused);
    const contents = { scripts: [], assets: [], documents: [{ ...wood, path }] };
    const change = (gloss: number): unknown => {
      library.materials.change(path, { gloss }, history);
      return library.materials.get(path)?.gloss;
    };
    library.setContents({
      ...contents,
      packages: [{ ...item, url: 'https://github.com/a/woods' }],
    });
    expect(change(0.7)).toBe(0.2);
    expect(refused.mock.calls).toEqual([
      [expect.stringContaining('woods is a downloaded version')],
    ]);
    expect(history.canUndo).toBe(false);
    library.setContents({ ...contents, packages: [item] });
    expect(change(0.7)).toBe(0.7);
  });

  it('do not count as changes of the scene', () => {
    const { editor, setGloss } = editorWithWood();
    setGloss(0.7);
    expect(editor.document.dirty).toBe(false);
    const cube = editor.createMesh('builtin:cube');
    setGloss(0.8);
    expect(editor.document.dirty).toBe(true);
    editor.inspect('project');
    editor.undo();
    expect(editor.inspected).toBe('project'); // where the user sees the material go back
    expect(editor.selection).toEqual([]);
    expect(editor.scene.roots).toEqual([cube]);
    expect(editor.document.dirty).toBe(true);
    editor.undo();
    expect(editor.document.dirty).toBe(false);
  });

  it('are read again when their files change, and keep the others', () => {
    const { library, changed, gloss } = editorWithWood();
    const gold = { path: 'Gold.material.json', contents: materialToJson({ metalness: 1 }) };
    library.setContents({ scripts: [], assets: [], documents: [wood, gold] });
    expect(changed.mock.calls).toEqual([[[gold.path]]]);
    expect(library.materials.paths).toEqual([gold.path, wood.path]);
    library.setContents({ scripts: [], assets: [], documents: [gold] });
    expect(changed).toHaveBeenLastCalledWith([wood.path]);
    expect(gloss()).toBeUndefined();
  });

  it('say what is wrong with a file', () => {
    const { library, gloss } = editorWithWood();
    const broken = { ...wood, contents: wood.contents.replace('0.2', '3') };
    const problems = library.setContents({ scripts: [], assets: [], documents: [broken] });
    expect(problems).toEqual(['Wood.material.json: gloss must be a number from 0 to 1']);
    expect(gloss()).toBeUndefined();
  });

  it('are followed when they are moved, also by undo', () => {
    const { editor, library, gloss, setGloss } = editorWithWood();
    setGloss(0.7);
    const path = 'old/Wood.material.json';
    const contents = materialToJson({ gloss: 0.7 });
    library.followFiles(new Map([[wood.path, path]]));
    library.setContents({ scripts: [], assets: [], documents: [{ path, contents }] });
    editor.undo();
    expect(gloss(path)).toBe(0.2);

    // Once the file is gone, there is nothing to undo.
    library.setContents({ scripts: [], assets: [] });
    editor.redo();
    expect(library.materials.paths).toEqual([]);
  });
});

describe('settings of images', () => {
  it('are changed with undo, for only the images they were changed for', () => {
    const editor = new Editor();
    const { library, history } = editor;
    const edited = vi.fn();
    library.events.on('unsaved-edited', edited);
    const change = (path: string, anisotropy: number): void =>
      library.changeTextureSettings([path], { anisotropy }, history);
    const load = (textureSettings: TextureSettingsByPath): void => {
      library.setContents({ scripts: [], assets: [], textureSettings });
    };
    load({ 'a.png': { wrapU: 'clamp' } });
    history.transact('Edit', () => change('a.png', 8));
    load({ 'a.png': { wrapU: 'clamp' }, 'b.png': { mipmaps: false } });
    expect(library.textureSettings['a.png']).toEqual({ wrapU: 'clamp', anisotropy: 8 });
    expect([...library.unsaved]).toEqual(['a.png']);
    editor.undo();
    expect(library.unsaved.size).toBe(0);
    expect(library.textureSettings).toEqual({
      'a.png': { wrapU: 'clamp' },
      'b.png': { mipmaps: false },
    });
    expect(edited).toHaveBeenCalledTimes(3);
  });
});

describe('changes that are not saved', () => {
  it('stay when something else changes the file, in the fields that they are about', () => {
    const { library, setGloss, gloss } = editorWithWood();
    setGloss(0.7);
    const contents = materialToJson({ gloss: 0.3, metalness: 1 });
    library.setContents({ scripts: [], assets: [], documents: [{ ...wood, contents }] });
    expect(library.materials.get(wood.path)).toMatchObject({ gloss: 0.7, metalness: 1 });
    expect([...library.unsaved]).toEqual([wood.path]);
    library.setContents({ scripts: [], assets: [], documents: [{ ...wood, contents: '{' }] });
    expect(gloss()).toBe(0.7);
  });

  it('can be taken back, which can be undone', () => {
    const { editor, library, setGloss, gloss } = editorWithWood();
    const { history } = editor;
    setGloss(0.7);
    library.changeAssetTags([wood.path], () => ['old'], history);
    library.setPreload(['a.png'], true, history);
    expect([...library.unsaved].sort()).toEqual([wood.path, 'a.png']);
    library.revert([wood.path], history);
    expect([gloss(), library.tagsOf(wood.path)]).toEqual([0.2, []]);
    expect([...library.unsaved]).toEqual(['a.png']);
    editor.undo();
    expect([gloss(), library.tagsOf(wood.path)]).toEqual([0.7, ['old']]);
  });

  it('follow the assets that they are about, and go when those are deleted', () => {
    const { editor, library } = editorWithWood();
    const { history } = editor;
    const file = (name: string) => ({ path: `public/${name}`, size: 1, modified: 1 });
    const load = (texture: string | null, ...names: string[]): void => {
      const document = { ...wood, contents: materialToJson({ colorMap: texture }) };
      const files = names.map(file);
      library.setContents({ scripts: [], assets: [], documents: [document], files });
    };
    load(null, 'a.png');
    library.materials.change(wood.path, { colorMap: 'a.png' }, history);
    library.changeTextureSettings(['a.png'], { mipmaps: false }, history);
    library.followFiles(new Map([['a.png', 'b.png']]));
    load(null, 'b.png');
    expect(library.materials.get(wood.path)?.colorMap).toBe('b.png');
    expect([...library.unsaved].sort()).toEqual([wood.path, 'b.png']);
    load(null);
    expect([...library.unsaved]).toEqual([wood.path]);
  });

  it('come back after Easel closed', () => {
    const before = editorWithWood();
    before.setGloss(0.7);
    before.library.setPreload(['a.png'], true, before.editor.history);
    const files = before.library.unsavedFiles();
    const { library, gloss } = editorWithWood();
    expect(library.restoreUnsaved(files)).toEqual([]);
    expect(gloss()).toBe(0.7);
    expect(library.game.preload).toEqual(['a.png']);
    expect([...library.unsaved].sort()).toEqual([wood.path, 'a.png']);
    expect(library.restoreUnsaved([{ ...wood, contents: '{' }])).toEqual([wood.path]);
    const deleted = { ...wood, path: 'Deleted.material.json' };
    expect(library.restoreUnsaved([deleted])).toEqual([deleted.path]);
  });
});
