// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { materialToJson } from '../../../shared/materials';
import { Editor } from '../core/editor';
import { InspectorPanel } from './inspector-panel';
import { chooseInMenu, referenceOf } from './reference-field.test-helpers';
import type { FileActions } from './project-controller';
import { ProjectPanel } from './project-panel';

const METAL = 'Metal.material.json';
const GLASS = 'Glass.material.json';

let editor: Editor;
let inspector: HTMLElement;
const saveAssets = vi.fn(() => Promise.resolve(true));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn(); // jsdom has no layout
  editor = new Editor();
  const fonts = ['Label.ttf', 'Thai.ttf', 'Title.ttf'];
  const names = [METAL, GLASS, 'Broken.material.json', 'sky.png', 'wood.png', ...fonts];
  editor.library.setContents({
    scripts: [],
    assets: [
      ...['sky.png', 'wood.png'].map((path) => ({ path, type: 'texture' })),
      ...fonts.map((path) => ({ path, type: 'font' })),
    ],
    files: names.map((name) => ({ path: `public/${name}`, size: 1, modified: 5 })),
    documents: [
      { path: METAL, contents: materialToJson({ color: [1, 0, 0] }) },
      { path: GLASS, contents: materialToJson({ blend: 'alpha', opacity: 0.5 }) },
      { path: 'Broken.material.json', contents: '{}' },
    ],
  });
  const panel = new ProjectPanel(editor, { saveAssets } as Partial<FileActions> as FileActions);
  inspector = new InspectorPanel(editor, panel).element;
  document.body.replaceChildren(panel.element, inspector);
  document.querySelector<HTMLElement>('.project-folders .tree-row')!.click();
});

/** Selects files by the names of their tiles. */
function select(...names: string[]): void {
  for (const [i, name] of names.entries()) {
    const tiles = [...document.querySelectorAll('.asset-tile')];
    const tile = tiles.find((t) => t.textContent === name)!;
    tile.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: i > 0 }));
  }
}

const field = <T extends HTMLElement = HTMLInputElement>(label: string): T => {
  const found = inspector.querySelector<T>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`No field "${label}"`);
  return found;
};

const isShown = (label: string): boolean => field(label).closest('[hidden]') === null;

function type(label: string, value: string): void {
  field(label).value = value;
  field(label).dispatchEvent(new Event('input'));
}

function choose(label: string, value: string): void {
  field(label).value = value;
  expect(field(label).value).toBe(value);
  field(label).dispatchEvent(new Event('change'));
}

const metal = () => editor.library.materials.get(METAL)!;
const glass = () => editor.library.materials.get(GLASS)!;

describe('a material in the Inspector', () => {
  it('is edited as one undo step for each field', () => {
    select('Metal');
    expect(field('Hex').value).toBe('#ff0000');
    field('Metalness').focus();
    type('Metalness', '0.2');
    type('Metalness', '0.25');
    expect(metal().metalness).toBe(0.25);
    field('Metalness').blur();
    field('Two Sided').click();
    expect(metal().twoSided).toBe(true);

    editor.undo();
    expect(field('Two Sided').checked).toBe(false);
    editor.undo();
    expect(metal().metalness).toBe(0);
    expect(field('Metalness').value).toBe('0');
    expect(editor.document.dirty).toBe(false); // it is no part of the scene
  });

  it('is saved or taken back with the buttons above it', () => {
    const button = (text: string): HTMLButtonElement =>
      [...inspector.querySelectorAll<HTMLButtonElement>('.save-bar button')].find(
        (b) => b.textContent === text,
      )!;
    const marked = (): (string | null)[] =>
      [...document.querySelectorAll('.asset-tile.unsaved')].map((tile) => tile.textContent);
    select('Metal');
    expect([button('Save').disabled, marked()]).toEqual([true, []]);
    field('Metalness').focus();
    type('Metalness', '0.2');
    expect(document.activeElement).toBe(field('Metalness')); // it was not made again
    expect([button('Save').disabled, marked()]).toEqual([false, ['Metal']]);
    button('Save').click();
    expect(saveAssets).toHaveBeenCalledWith([METAL]);
    field('Metalness').blur();
    button('Revert').click();
    expect(metal().metalness).toBe(0);
    expect(field('Metalness').value).toBe('0');
    expect([button('Revert').disabled, marked()]).toEqual([true, []]);
  });

  it('makes a new map visible in the same step', () => {
    select('Metal');
    chooseInMenu('Emissive Map', 'sky.png');
    chooseInMenu('Metalness Map', 'wood.png');
    expect(metal()).toMatchObject({ emissiveMap: 'sky.png', emissive: [1, 1, 1], metalness: 1 });
    editor.undo();
    editor.undo();
    expect(metal()).toMatchObject({ emissiveMap: null, emissive: [0, 0, 0], metalness: 0 });
    // Only with a new one: this color was chosen.
    editor.library.materials.change(METAL, { emissiveMap: 'sky.png' }, editor.history);
    chooseInMenu('Emissive Map', 'wood.png');
    expect(metal().emissive).toEqual([0, 0, 0]);
  });

  it('hides what makes no difference', () => {
    select('Metal');
    // The map is a field for a file, which is found differently.
    const shown = (): boolean[] => [
      isShown('Opacity'),
      referenceOf('Opacity Map').closest('[hidden]') === null,
      isShown('Opacity Channel'),
    ];
    expect(shown()).toEqual([false, false, false]);
    choose('Blending', 'alpha');
    expect(shown()).toEqual([true, true, false]);
    chooseInMenu('Opacity Map', 'wood.png');
    expect(shown()).toEqual([true, true, true]);
    choose('Blending', 'opaque');
    expect(shown()).toEqual([false, false, false]);

    expect(isShown('Opacity Map Uses UV 2')).toBe(true);
    field('Opacity Map Uses UV 2').click();
    expect(metal().secondUv).toEqual(['opacityMap']);
    field('Unlit').click();
    expect([isShown('Gloss'), isShown('Emissive'), isShown('Color')]).toEqual([false, false, true]);
  });

  it('is edited together with others', () => {
    select('Metal', 'Glass');
    expect(field('Opacity').placeholder).toBe('—');
    choose('Blending', 'additive');
    type('Opacity', '0.3');
    for (const material of [metal(), glass()]) {
      expect(material).toMatchObject({ blend: 'additive', opacity: 0.3 });
    }
    expect(metal().color).toEqual([1, 0, 0]);
  });

  it('cannot be edited if its file is broken', () => {
    select('Broken');
    expect(inspector.querySelector('.details-fields')).toBeNull();
    expect(inspector.textContent).toContain('not a valid material');
  });
});

describe('an image in the Inspector', () => {
  it('marks a selection for startup independently of the scene', () => {
    select('sky.png');
    field('Preload').click();
    expect(editor.library.game.preload).toEqual(['sky.png']);
    select('sky.png', 'wood.png');
    expect(field('Preload').indeterminate).toBe(true);
    field('Preload').click();
    expect(editor.library.game.preload).toEqual(['sky.png', 'wood.png']);
    expect(editor.document.dirty).toBe(false);
  });
  it('has settings, which can be undone', () => {
    select('sky.png');
    const image = inspector.querySelector<HTMLImageElement>('.details-preview');
    expect(image?.src).toBe('easel-asset://project/sky.png?v=5');
    choose('Filter', 'nearest');
    choose('Wrap U', 'clamp');
    choose('Holds Colors (sRGB)', 'false');
    field('Mipmaps').click();
    type('Anisotropy', '7.6');
    const settings = { filter: 'nearest', wrapU: 'clamp', mipmaps: false, anisotropy: 8 };
    expect(editor.library.textureSettings).toEqual({ 'sky.png': { ...settings, srgb: false } });

    choose('Holds Colors (sRGB)', 'auto');
    expect(editor.library.textureSettings).toEqual({ 'sky.png': settings });
    for (let i = 0; i < 6; i++) editor.undo();
    expect(editor.library.textureSettings).toEqual({});
    expect(field('Filter').value).toBe('trilinear');
  });

  it('is edited together with others, but not with materials', () => {
    select('sky.png', 'wood.png');
    choose('Wrap V', 'mirror');
    const expected = { 'sky.png': { wrapV: 'mirror' }, 'wood.png': { wrapV: 'mirror' } };
    expect(editor.library.textureSettings).toEqual(expected);
    select('sky.png', 'Metal');
    expect(inspector.querySelector('.details-fields')).toBeNull();
  });
});

describe('a font in the Inspector', () => {
  const shown = (i: number): boolean =>
    referenceOf(`Fallback Font ${i}`).closest('[hidden]') === null;

  it('has settings, which can be undone and are saved with the others', () => {
    select('Title.ttf');
    type('Letter Spacing', '0.05');
    type('Line Spacing', '99');
    field('Kerning').click();
    const settings = { letterSpacing: 0.05, lineSpacing: 5, kerning: false };
    expect(editor.library.fontSettings).toEqual({ 'Title.ttf': settings });
    const [file] = editor.library.unsavedFiles();
    expect(file).toMatchObject({ path: 'font-settings.json' });
    for (let i = 0; i < 3; i++) editor.undo();
    expect(editor.library.fontSettings).toEqual({});
    expect(field('Letter Spacing').value).toBe('0');
  });

  it('falls back to other fonts, one after the other', () => {
    select('Title.ttf');
    expect([1, 2].map(shown)).toEqual([true, false]);
    chooseInMenu('Fallback Font 1', 'Thai.ttf');
    expect([1, 2, 3].map(shown)).toEqual([true, true, false]);
    chooseInMenu('Fallback Font 2', 'Label.ttf');
    const chosen = (): object => editor.library.fontSettings['Title.ttf'] ?? {};
    expect(chosen()).toEqual({ fallbacks: ['Thai.ttf', 'Label.ttf'] });
    chooseInMenu('Fallback Font 1', 'None');
    expect(chosen()).toEqual({ fallbacks: ['Label.ttf'] });
    editor.undo();
    editor.undo();
    expect([2, 3].map(shown)).toEqual([true, false]);
    editor.library.followFiles(new Map([['Thai.ttf', 'more/Thai.ttf']]));
    expect(chosen()).toEqual({ fallbacks: ['more/Thai.ttf'] }); // also what is not saved
  });
});
