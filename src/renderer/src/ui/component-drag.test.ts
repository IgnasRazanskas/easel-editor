// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { CameraComponent } from '../core/components/camera';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { HierarchyPanel } from './hierarchy-panel';
import { InspectorPanel } from './inspector-panel';

let editor: Editor;
let hierarchy: HTMLElement;
let inspector: HTMLElement;
/** Has a Camera with a field of view of 30, and is selected. */
let source: GameObject;
let target: GameObject;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyC' }));
  editor = new Editor();
  hierarchy = new HierarchyPanel(editor).element;
  inspector = new InspectorPanel(editor).element;
  document.body.replaceChildren(hierarchy, inspector);
  target = editor.createEmpty();
  source = editor.createEmpty();
  editor.addComponent(source, new CameraComponent({ fov: 30 }));
});

const row = (object: GameObject): HTMLElement =>
  hierarchy.querySelector<HTMLElement>(`.tree-row[data-id="${object.id}"]`)!;
const header = (): HTMLElement =>
  inspector.querySelector<HTMLElement>('[data-type="camera"] .component-header')!;
const key = (type: 'keydown' | 'keyup', code: string, name = code): void => {
  window.dispatchEvent(new KeyboardEvent(type, { code, key: name, cancelable: true }));
};
const fov = (object: GameObject): number | undefined => object.getComponent(CameraComponent)?.fov;
const notification = (): string => document.querySelector('.notifications')?.textContent ?? '';

/** Presses the Camera's header and moves the mouse over something. */
function dragOver(element: Element): void {
  document.elementFromPoint = () => element; // jsdom has no layout
  header().dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
  window.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 50 }));
}

function release(): void {
  window.dispatchEvent(new PointerEvent('pointerup', { button: 0, clientX: 50, clientY: 50 }));
  window.dispatchEvent(new MouseEvent('click')); // as a browser does, which the drag swallows
}

describe('dragging a component onto an object in the Hierarchy', () => {
  it('moves it there, as one undo step, and keeps the selection', () => {
    dragOver(row(target));
    expect(row(target).classList).toContain('drop-inside');
    release();
    expect(fov(target)).toBe(30);
    expect(fov(source)).toBeUndefined();
    expect(editor.selection).toEqual([source]);
    expect(row(target).classList).not.toContain('drop-inside');
    expect(document.body.dataset['componentDrag']).toBeUndefined();

    editor.history.undo();
    expect(fov(source)).toBe(30);
    expect(fov(target)).toBeUndefined();
  });

  it('copies it if C is held when the mouse is released', () => {
    dragOver(row(target));
    key('keydown', 'KeyC', 'c'); // pressed during the drag
    expect(document.body.dataset['componentDrag']).toBe('copy');
    release();
    expect(fov(target)).toBe(30);
    expect(fov(source)).toBe(30);
  });

  it('copies it if C was held before the drag started', () => {
    key('keydown', 'KeyC', 'c');
    dragOver(row(target));
    release();
    expect(fov(source)).toBe(30);
    expect(fov(target)).toBe(30);
  });

  it('moves it if C was released before the mouse', () => {
    dragOver(row(target));
    key('keydown', 'KeyC', 'c');
    key('keyup', 'KeyC', 'c');
    release();
    expect(fov(source)).toBeUndefined();
  });

  it('takes it from all selected objects, with the values of the active one', async () => {
    const other = editor.createEmpty();
    editor.addComponent(other, new CameraComponent({ fov: 90 }));
    editor.setSelection([other, source]);
    await Promise.resolve(); // the Hierarchy draws its rows after an edit
    dragOver(row(target));
    release();
    expect([fov(source), fov(other), fov(target)]).toEqual([undefined, undefined, 30]);
  });

  it('does not replace a component the object has already', async () => {
    editor.addComponent(target, new CameraComponent({ fov: 60 }));
    await Promise.resolve(); // the Hierarchy draws its rows after an edit
    dragOver(row(target));
    expect(row(target).classList).not.toContain('drop-inside');
    release();
    expect([fov(source), fov(target)]).toEqual([30, 60]);
    expect(notification()).toMatch(/has a Camera component already/);
  });

  it('does nothing on its own row, or after Escape', () => {
    dragOver(row(source));
    release();
    expect(fov(source)).toBe(30);

    dragOver(row(target));
    key('keydown', 'Escape');
    expect(row(target).classList).not.toContain('drop-inside');
    release();
    expect([fov(source), fov(target)]).toEqual([30, undefined]);
  });
});
