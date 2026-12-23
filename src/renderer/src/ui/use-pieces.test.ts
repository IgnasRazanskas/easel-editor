// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import type { WorldUiComponent } from '../core/components/world-ui';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { hasSources, usePieces } from './use-pieces';

const ATLAS = 'ui/Atlas.sprite.json';
const SHEET = 'ui/Run.sprite.json';

let editor: Editor;

beforeEach(() => {
  document.body.replaceChildren();
  editor = new Editor();
  const sprite = (source?: string): string => {
    const frames = [{ name: 'coin', rect: [0, 0, 8, 8], source }];
    return JSON.stringify({ format: 'easel-sprite', version: 1, texture: 'ui/Atlas.png', frames });
  };
  editor.library.setContents({
    scripts: [],
    assets: [],
    documents: [
      { path: ATLAS, contents: sprite('ui/coin.png') },
      { path: SHEET, contents: sprite() },
    ],
  });
});

const element = (object: GameObject): WorldUiComponent =>
  object.getComponentByType('element') as WorldUiComponent;

const shown = (object: GameObject): unknown[] =>
  ['image', 'spriteFrame'].map((key) => element(object).getProperty(key));

function createImage(image: string): GameObject {
  const object = editor.createUi('panel');
  element(object).setProperty('image', image);
  return object;
}

it('uses the pieces for the packed images in the scene, but not inside of prefabs', () => {
  const coin = createImage('ui/coin.png');
  const other = createImage('ui/other.png');
  const instance = createImage('ui/coin.png');
  editor.prefabs.create(instance, 'prefabs');

  usePieces(editor, ATLAS);
  expect(shown(coin)).toEqual([ATLAS, 'coin']);
  expect(shown(other)).toEqual(['ui/other.png', 0]);
  expect(shown(instance)).toEqual(['ui/coin.png', 0]);
  expect(document.querySelector('.notification')?.textContent).toBe(
    '1 Element uses the atlas now. 1 in prefabs did not change. Open the prefabs to do it there.',
  );
  editor.undo();
  expect(shown(coin)).toEqual(['ui/coin.png', 0]);
});

it('is only for sprites that know what was packed', () => {
  expect(hasSources(editor, ATLAS)).toBe(true);
  expect(hasSources(editor, SHEET)).toBe(false);
  usePieces(editor, ATLAS);
  expect(document.querySelector('.notification')?.textContent).toBe(
    'No Elements here had to change.',
  );
});
