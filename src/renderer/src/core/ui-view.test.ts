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

it('opens the UI view to show what is only there, but not in a running game', () => {
  const button = editor.createUi('button', { parent: overlay('Hud', 0) });
  const cube = editor.createEmpty();
  const framed: (readonly GameObject[])[] = [];
  editor.events.on('frame-requested', (objects) =>
    framed.push([editor.uiView, ...objects] as never),
  );
  editor.setSelection([button, cube]);
  editor.frameSelected();
  expect(editor.uiView).toBe(false);
  editor.setSelection([button]);
  editor.frameSelected();
  expect(framed).toEqual([
    [false, button, cube],
    [true, button],
  ]);

  const game = new Editor(undefined, { isGame: true });
  game.frame([game.createUi('overlay-screen')]);
  expect(game.uiView).toBe(false);
});

it('opens the UI view with a prefab that is only there, and goes back to the scene as it was', () => {
  const hud = overlay('Hud', 0);
  const button = editor.createUi('button', { parent: hud });
  const buttonPrefab = editor.prefabs.create(button, 'prefabs');
  const hudPrefab = editor.prefabs.create(hud, 'prefabs');
  const lamp = editor.prefabs.create(editor.createEmpty(), 'prefabs');

  editor.openPrefab(lamp);
  expect(editor.uiView).toBe(false);
  editor.openPrefab(hudPrefab);
  expect(editor.uiView).toBe(true);
  editor.closePrefab();
  expect([editor.focus?.prefab, editor.uiView]).toEqual([lamp.id, false]);
  editor.closePrefab();

  // From the scene, a button is in the overlay there. On its own, it can be for either.
  editor.openPrefab(buttonPrefab, button);
  expect(editor.uiView).toBe(true);
  editor.closePrefab();
  expect(editor.uiView).toBe(false);
  editor.openPrefab(buttonPrefab);
  expect(editor.uiView).toBe(false);
  editor.closePrefab();

  editor.setUiView(true);
  editor.openPrefab(hudPrefab);
  editor.closePrefab();
  expect(editor.uiView).toBe(true);
});
