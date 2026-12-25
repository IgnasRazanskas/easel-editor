// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { HierarchyPanel } from './hierarchy-panel';

let editor: Editor;
let hierarchy: HTMLElement;
let level: GameObject;
let crate: GameObject;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined; // jsdom does not implement it
  editor = new Editor();
  hierarchy = new HierarchyPanel(editor).element;
  document.body.replaceChildren(hierarchy);
  level = editor.createEmpty();
  editor.rename(level, 'Level');
  crate = editor.createMesh('builtin:cube', { parent: level });
  editor.rename(crate, 'Crate');
});

const eye = (object: GameObject): HTMLElement =>
  hierarchy.querySelector<HTMLElement>(`[data-id="${object.id}"] .tree-eye`)!;

describe('hiding objects in the scene view', () => {
  it('hides an object and what is inside it, without touching the scene', () => {
    editor.markSaved('/p/a.scene.json');
    const before = editor.serialize();
    editor.setHidden([level], true);
    expect(editor.isHidden(level)).toBe(true);
    expect(editor.isHidden(crate)).toBe(false);
    expect(editor.isHiddenInView(crate)).toBe(true);
    expect(editor.document.dirty).toBe(false);
    expect(editor.serialize()).toBe(before);
    // Undo takes back the name and the creation of the crate, not the hiding.
    editor.undo();
    editor.undo();
    expect(level.children).toEqual([]);
    expect(editor.isHidden(level)).toBe(true);

    editor.setHidden([level], false);
    expect(editor.isHiddenInView(level)).toBe(false);
  });

  it('tells when objects are hidden or shown, but not when nothing changes', () => {
    let count = 0;
    editor.events.on('visibility-changed', () => count++);
    editor.setHidden([crate], true);
    editor.setHidden([crate], true);
    editor.setHidden([crate], false);
    expect(count).toBe(2);
  });

  it('lists only the hidden objects that are in the scene', () => {
    editor.setHidden([crate], true);
    editor.setHiddenObjects([crate.id, 'gone']);
    expect(editor.hiddenObjects).toEqual([crate.id]);
  });

  it('shows everything again when another scene is opened', () => {
    editor.setHidden([crate], true);
    editor.newScene();
    expect(editor.hiddenObjects).toEqual([]);
  });

  it('has an eye on every row that hides the object when it is clicked', () => {
    expect(eye(level).getAttribute('aria-pressed')).toBe('false');
    eye(level).click();
    expect(editor.isHidden(level)).toBe(true);
    expect(eye(level).getAttribute('aria-pressed')).toBe('true');
    expect(eye(level).classList.contains('on')).toBe(true);
    // The child is hidden by its parent, and can be hidden on its own.
    expect(eye(crate).classList.contains('inherited')).toBe(true);
    expect(eye(crate).getAttribute('aria-pressed')).toBe('false');
    eye(level).click();
    expect(editor.isHidden(level)).toBe(false);
    expect(eye(crate).classList.contains('inherited')).toBe(false);
  });

  it('leaves the selection alone when the eye is clicked', () => {
    editor.select(crate);
    eye(level).click();
    expect(editor.selection).toEqual([crate]);
  });

  it('hides all selected objects when the eye of one of them is clicked', () => {
    editor.setSelection([level, crate]);
    eye(crate).click();
    expect(editor.isHidden(level)).toBe(true);
    expect(editor.isHidden(crate)).toBe(true);
  });
});
