// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { animGraphToJson, EMPTY_ANIM_GRAPH } from '../../../shared/anim-graph';
import { materialToJson } from '../../../shared/materials';
import { AnimComponent } from '../core/components/anim';
import { SpriteComponent } from '../core/components/sprite';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { ASSET_DRAG_TYPE, FILE_DRAG_TYPE } from './drag-types';
import { InspectorPanel } from './inspector-panel';
import { chooseInMenu, openMenu, valueOf } from './reference-field.test-helpers';

const BODY = 'Robot/Body.mesh.glb';
const METAL = 'Robot/Metal.material.json';
const GLASS = 'Robot/Glass.material.json';

let editor: Editor;
let inspector: HTMLElement;
let object: GameObject;

beforeEach(() => {
  editor = new Editor();
  editor.library.setContents({
    scripts: [],
    assets: [
      { path: 'Robot/Walk.anim.glb', type: 'animation' },
      { path: 'Robot/Idle.anim.glb', type: 'animation' },
    ],
    documents: [
      { path: METAL, contents: materialToJson({ metalness: 1 }) },
      { path: GLASS, contents: materialToJson({ opacity: 0.5 }) },
      { path: 'Robot.animgraph.json', contents: animGraphToJson(EMPTY_ANIM_GRAPH) },
    ],
    meshes: [
      {
        path: BODY,
        slots: ['Metal', 'Visor'],
        bones: ['Hip'],
        bounds: { center: [0, 1, 0], halfExtents: [0.5, 1, 0.5] },
      },
    ],
  });
  inspector = new InspectorPanel(editor).element;
  document.body.replaceChildren(inspector);
  object = editor.createMesh('builtin:cube');
});

const mesh = (o = object): MeshRendererComponent => o.getComponent(MeshRendererComponent)!;

/** The labels of the fields that are shown, leaving out those of the Transform. */
function labels(): (string | null)[] {
  const sections = [...inspector.querySelectorAll('.component')].slice(1);
  const all = sections.flatMap((s) => [...s.querySelectorAll('.field-label, summary')]);
  return all.filter((e) => !e.closest('[hidden]')).map((e) => e.textContent);
}

const input = <T extends HTMLElement>(label: string): T => {
  // A field for a file or object tells what it refers to after its label.
  const found = inspector.querySelector<T>(
    `[aria-label="${label}"], .object-field[aria-label^="${label}: "]`,
  );
  if (!found) throw new Error(`No "${label}" among ${labels().join(', ')}`);
  return found;
};

const choices = (label: string): string[] =>
  [...input<HTMLSelectElement>(label).options].slice(1).map((o) => o.text);

function choose(label: string, value: string): void {
  const select = input<HTMLSelectElement>(label);
  select.value = value;
  expect(select.value).toBe(value);
  select.dispatchEvent(new Event('change'));
}

/** Drags something from the Project panel onto a field. */
function drop(label: string, data: Record<string, string>): void {
  const dataTransfer = { types: Object.keys(data), getData: (type: string) => data[type] ?? '' };
  for (const type of ['dragover', 'drop']) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true });
    input(label).dispatchEvent(Object.assign(event, { dataTransfer }));
  }
}

it('chooses a sprite and switches between a frame and playback with undo', () => {
  const path = 'icons.sprite.json';
  const contents = JSON.stringify({
    format: 'easel-sprite',
    version: 1,
    texture: 'icons.png',
    mode: 'sliced',
    frames: [
      { name: 'up', rect: [0, 0, 4, 4] },
      { name: 'down', rect: [4, 0, 4, 4] },
    ],
  });
  editor.library.setContents({ scripts: [], assets: [], documents: [{ path, contents }] });
  const sprite = new SpriteComponent();
  editor.addComponent(object, sprite);
  chooseInMenu('Sprite', 'icons');
  expect(choices('Frame')).toEqual(['0 · up', '1 · down']);
  choose('Frame', '1');
  expect(sprite.toJSON()).toEqual({ type: 'sprite', asset: path, frame: 1 });
  input<HTMLInputElement>('Animated').click();
  expect(labels()).toEqual(
    expect.arrayContaining(['Loop', 'Autoplay', 'Frames per Second', 'Width', 'Height']),
  );
  expect(labels()).not.toContain('Frame');
  editor.undo();
  expect(labels()).toContain('Frame');
  expect(labels()).not.toContain('Loop');
});

describe('a Mesh Renderer in the Inspector', () => {
  it('chooses a batch group and keeps missing references visible', () => {
    editor.library.setGame({
      ...editor.library.game,
      batchGroups: [{ name: 'Trees', dynamic: false, maxAabbSize: 50 }],
    });
    choose('Batch Group', 'Trees');
    expect(mesh().toJSON()).toMatchObject({ batchGroup: 'Trees' });
    editor.library.setGame({ ...editor.library.game, batchGroups: [] });
    expect(choices('Batch Group')).toEqual(['None', 'Missing (Trees)']);
    editor.undo();
    expect(mesh().toJSON()).not.toHaveProperty('batchGroup');
  });
  it('offers the meshes of the project, and a material for each slot of them', () => {
    expect(labels()).toEqual([
      'Mesh',
      'Materials',
      'Material',
      'Bounds',
      'Custom Bounds',
      'Batch Group',
      'Cast Shadows',
      'Receive Shadows',
      'Lightmapped',
      'Layers',
      'World',
    ]);
    expect(openMenu('Mesh', 'torus')).toEqual(['Torus']);
    chooseInMenu('Mesh', 'Body');
    expect(mesh().mesh).toBe(BODY);
    expect(labels().slice(1, 5)).toEqual(['Materials', 'Metal', 'Visor', 'Root Bone']);

    expect(openMenu('Visor')).toEqual(['Default', 'Robot']);
    expect(openMenu('Visor', 'robot')).toEqual(['Glass', 'Metal']);
    chooseInMenu('Visor', 'Glass');
    expect(mesh().materials).toEqual([null, GLASS]);
    editor.undo();
    expect(mesh().materials).toEqual([]);
    expect(valueOf('Visor')).toBe('Default');
  });

  it('keeps showing materials that are missing, or of slots that the mesh has no more', () => {
    mesh().setProperties({ materials: [METAL, 'Gone.material.json'] });
    expect(labels().slice(1, 4)).toEqual(['Materials', 'Material', 'Slot 2']);
    expect(valueOf('Slot 2')).toBe('Missing (Gone.material.json)');
    chooseInMenu('Slot 2', 'Default');
    expect(mesh().materials).toEqual([METAL]);
    expect(labels()).not.toContain('Slot 2');
  });

  it('takes files that are dragged from the Project panel', () => {
    drop('Mesh', { [ASSET_DRAG_TYPE]: BODY, [FILE_DRAG_TYPE]: JSON.stringify([BODY]) });
    drop('Metal', { [FILE_DRAG_TYPE]: JSON.stringify(['wood.png', METAL]) });
    expect(mesh()).toMatchObject({ mesh: BODY, materials: [METAL] });
    drop('Mesh', { [ASSET_DRAG_TYPE]: 'builtin:cone' });
    expect(mesh().mesh).toBe('builtin:cone');
    drop('Mesh', { [FILE_DRAG_TYPE]: JSON.stringify([METAL]) });
    expect(mesh().mesh).toBe('builtin:cone');
    expect(document.body.textContent).toContain('Metal.material.json cannot be used as Mesh.');
  });

  it('edits all selected objects, each where it has the slot', () => {
    const body = editor.createMesh(BODY);
    editor.setSelection([object, body]);
    expect(labels().slice(2, 4)).toEqual(['Material', 'Visor']);
    chooseInMenu('Material', 'Metal');
    chooseInMenu('Visor', 'Glass');
    expect(mesh().materials).toEqual([METAL]);
    expect(mesh(body).materials).toEqual([METAL, GLASS]);
  });

  it('starts custom bounds with those of the mesh', () => {
    chooseInMenu('Mesh', 'Body');
    input('Custom Bounds').click();
    expect(mesh().bounds).toEqual({ center: [0, 1, 0], halfExtents: [0.5, 1, 0.5] });
    const height = input<HTMLInputElement>('Half Extents Y');
    height.value = '-3';
    height.dispatchEvent(new Event('input'));
    expect(mesh().bounds?.halfExtents).toEqual([0.5, 0, 0.5]);
    input('Custom Bounds').click();
    expect(mesh().bounds).toBeNull();
    expect(labels()).not.toContain('Center');
  });

  it('shows a material in the Project panel', () => {
    const reveal = vi.fn();
    editor.library.events.on('reveal-requested', reveal);
    const button = input<HTMLButtonElement>('Show Material in the Project panel');
    expect(button.disabled).toBe(true);
    chooseInMenu('Material', 'Metal');
    button.click();
    expect(reveal).toHaveBeenCalledWith(METAL);
  });
});

describe('an Anim component in the Inspector', () => {
  it('plays a clip, or what a graph says', () => {
    const anim = new AnimComponent();
    editor.addComponent(object, anim);
    const shown = (): (string | null)[] => labels().slice(labels().indexOf('Graph'));
    expect(shown()).toEqual(['Graph', 'Clip', 'Speed', 'Loop', 'Autoplay']);
    expect(openMenu('Clip', 'robot')).toEqual(['Idle', 'Walk']);
    chooseInMenu('Clip', 'Walk');
    input('Loop').click();
    expect(anim.toJSON()).toEqual({ type: 'anim', clip: 'Robot/Walk.anim.glb', loop: false });

    chooseInMenu('Graph', 'Robot');
    expect(shown()).toEqual(['Graph', 'Speed', 'Autoplay']);
    expect(anim.graph).toBe('Robot.animgraph.json');

    const request = vi.fn();
    editor.library.events.on('graph-requested', request);
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.list-add')];
    const edit = buttons.find((button) => button.textContent === 'Edit Graph');
    expect(edit?.hidden).toBe(false);
    edit?.click();
    expect(request).toHaveBeenCalledWith('Robot.animgraph.json');
    chooseInMenu('Graph', 'None');
    expect(edit?.hidden).toBe(true);
  });
});
