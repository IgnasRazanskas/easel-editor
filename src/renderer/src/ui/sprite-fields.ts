import type { SpriteComponent } from '../core/components/sprite';
import type { Editor } from '../core/editor';
import { assetField } from './asset-field';
import { h } from './dom';
import {
  checkboxField,
  colorField,
  numberField,
  selectField,
  sharedValue,
  visibleIf,
  withProperties,
  type Field,
} from './fields';
import { editSprite } from './sprite-editor';

export function spriteFields(editor: Editor, sprites: readonly SpriteComponent[]): Field[] {
  const { library, history } = editor;
  const path = () => sharedValue(sprites, (s) => s.asset) ?? null;
  const animated = () => sprites.some((s) => s.getProperty('animated'));
  const sliced = () =>
    sprites.some((s) => (library.sprites.get(s.asset)?.mode ?? 'simple') !== 'simple');
  const flag = (name: string, key: 'flipX' | 'flipY' | 'animated' | 'loop' | 'autoplay') =>
    checkboxField(
      name,
      sprites,
      (s) => s.getProperty(key),
      (s, value) => s.setProperty(key, value),
      history,
    );
  const size = (name: string, key: 'width' | 'height' | 'fps') =>
    numberField(
      name,
      sprites,
      (s) => s.getProperty(key),
      (s, value) => s.setProperty(key, value),
      history,
      { min: 0.001 },
    );
  const edit = h('button', { class: 'list-add', text: 'Edit Sprite', attrs: { type: 'button' } });
  edit.onclick = () => {
    const asset = path();
    if (asset) editSprite(editor, asset);
  };
  const fields = withProperties(
    [
      assetField(
        'Sprite',
        { paths: library.sprites.paths, canShow: true },
        editor,
        sprites,
        (s) => s.asset,
        (s, asset) => s.setProperties({ asset, frame: 0 }),
      ),
      flag('Animated', 'animated'),
      visibleIf(() => sprites.some((s) => !s.getProperty('animated')), frameField(editor, sprites)),
      visibleIf(animated, size('Frames per Second', 'fps')),
      visibleIf(animated, flag('Loop', 'loop')),
      visibleIf(animated, flag('Autoplay', 'autoplay')),
      visibleIf(sliced, size('Width', 'width')),
      visibleIf(sliced, size('Height', 'height')),
      colorField(
        'Tint',
        sprites,
        (s) => s.getProperty('color'),
        (s, color) => s.setProperty('color', color as [number, number, number, number]),
        history,
      ),
      flag('Flip X', 'flipX'),
      flag('Flip Y', 'flipY'),
    ],
    [
      'asset',
      'animated',
      'frame',
      'fps',
      'loop',
      'autoplay',
      'width',
      'height',
      'color',
      'flipX',
      'flipY',
    ],
  );
  return fields.toSpliced(
    1,
    0,
    visibleIf(() => !!library.sprites.get(path()), { element: edit, refresh: () => undefined }),
  );
}

/** Rebuild the choices when a different sprite is assigned, including on undo. */
function frameField(editor: Editor, sprites: readonly SpriteComponent[]): Field {
  const element = h('div');
  let field: Field;
  let previous: string | undefined;
  const refresh = (): void => {
    const paths = sprites.map((s) => s.asset);
    const key = JSON.stringify(paths);
    if (key !== previous) {
      previous = key;
      const lists = paths.map((path) => editor.library.sprites.get(path)?.frames ?? []);
      const count = Math.min(...lists.map((list) => list.length));
      const same = new Set(paths).size === 1;
      const choices = Array.from({ length: count }, (_, i) => ({
        value: String(i),
        label: same ? i + ' · ' + lists[0]![i]!.name : String(i),
      }));
      field = selectField(
        'Frame',
        choices,
        sprites,
        (s) => String(s.getProperty('frame')),
        (s, value) => s.setProperty('frame', Number(value)),
        editor.history,
      );
      element.replaceChildren(field.element);
    }
    field.refresh();
  };
  return { element, refresh };
}
