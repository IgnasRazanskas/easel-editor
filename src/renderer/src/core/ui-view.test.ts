import { beforeEach, expect, it } from 'vitest';
import { Editor } from './editor';
import type { GameObject } from './game-object';

let editor: Editor;

beforeEach(() => {
  editor = new Editor();
});

function overlay(name: string, priority: number): GameObject {
  const screen = editor.createUi('overlay-screen');
  screen.setName(name);
  screen.getComponentByType('screen')!.setProperties({ priority });
  return screen;
}

const parentName = (object: GameObject): string | undefined => object.parent?.name;

it('shows the Elements of overlays, and none of the world', () => {
  const button = editor.createUi('button', { parent: overlay('Hud', 0) });
  const sign = editor.createUi('button');
  expect(editor.isInUiView(button)).toBe(true);
  expect(editor.isInUiView(button.children[0]!)).toBe(true);
  expect(editor.isInUiView(sign)).toBe(false);
  expect(editor.isInUiView(editor.createEmpty({ parent: button }))).toBe(false);
});

it('puts new UI into the overlay on top, but keeps to the parent if that is in one', () => {
  const back = overlay('Back', 0);
  overlay('Front', 5);
  const world = editor.createEmpty();
  expect(parentName(editor.createUi('panel', { parent: world, inOverlay: true }))).toBe('Front');
  expect(parentName(editor.createUi('panel', { parent: back, inOverlay: true }))).toBe('Back');

  editor.setEnabled([editor.uiParent()!], false);
  expect(parentName(editor.createUi('panel', { inOverlay: true }))).toBe('Back');
});

it('makes an overlay for the first UI', () => {
  const button = editor.createUi('button', { inOverlay: true });
  expect(button.parent?.getComponentByType('screen')?.getProperty('space')).toBe('overlay');
});

it('shows the UI of an open prefab without a Screen, and adds to it without one', () => {
  const button = editor.createUi('button', { parent: overlay('Hud', 0) });
  editor.openPrefab(editor.prefabs.create(button, 'prefabs'));
  const root = editor.focus!.root;
  expect(editor.isInUiView(root)).toBe(true);
  expect(editor.createUi('image', { inOverlay: true }).parent).toBe(root);
  expect(editor.createUi('image', { parent: root }).parent).toBe(root);
  expect([...editor.scene.objects()].some((o) => o.hasComponent('screen'))).toBe(false);
});

it('leaves the UI view for a tool of a package, and such a tool for the UI view', () => {
  const shown: boolean[] = [];
  editor.events.on('ui-view-changed', (isShown) => shown.push(isShown));
  editor.setUiView(true);
  editor.setPackageTool('draw');
  expect(editor.uiView).toBe(false);
  editor.setUiView(true);
  expect(editor.packageTool).toBeNull();
  expect(shown).toEqual([true, false, true]);
});
