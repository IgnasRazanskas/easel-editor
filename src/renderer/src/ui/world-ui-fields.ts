import {
  uiChoices,
  uiRanges,
  uiReferences,
  type WorldUiComponent,
} from '../core/components/world-ui';
import { objectField } from './object-field';
import type { Editor } from '../core/editor';
import { labelFromName } from '../core/naming';
import { assetField } from './asset-field';
import {
  checkboxField,
  colorField,
  numberField,
  selectField,
  textField,
  vectorField,
  visibleIf,
  type Field,
} from './fields';

function applicable(component: WorldUiComponent, key: string): boolean {
  if (key === 'bounceAmount') return component.getProperty('scrollMode') === 'bounce';
  if (key === 'mouseWheelSensitivity') return !!component.getProperty('useMouseWheel');
  if (component.type !== 'element') return true;
  const kind = component.getProperty('kind');
  if (['font', 'fontSize', 'lineHeight', 'alignment', 'text', 'key', 'wrapLines'].includes(key))
    return kind === 'text';
  if (key === 'image' || key === 'mask') return kind === 'image';
  if (key === 'spriteFrame') {
    const image = component.getProperty('image');
    return kind === 'image' && typeof image === 'string' && image.endsWith('.sprite.json');
  }
  if (key === 'color') return kind !== 'group';
  const [left, bottom, right, top] = component.getProperty('anchor') as number[];
  if (key === 'margin') return left !== right || bottom !== top;
  if (key === 'width') return left === right;
  if (key === 'height') return bottom === top;
  return true;
}

export function worldUiFields(editor: Editor, targets: readonly WorldUiComponent[]): Field[] {
  const { history, library } = editor;
  const fieldFor = (key: string): Field => {
    const label = key === 'key' ? 'Translation Key' : labelFromName(key);
    const get = (c: WorldUiComponent) => c.getProperty(key);
    const initial = get(targets[0]!);
    const range = uiRanges[key];
    const limit = (n: number) =>
      Math.min(
        range?.max ?? Infinity,
        Math.max(range?.min ?? -Infinity, range?.integer ? Math.round(n) : n),
      );
    const set = (c: WorldUiComponent, value: unknown) => c.setProperty(key, value);
    if (uiReferences.has(key))
      return objectField(label, editor, targets, (c) => get(c) as string | null, set);
    if (key === 'font' || key === 'image') {
      const paths =
        key === 'font'
          ? library.pathsOfType('font')
          : [...library.pathsOfType('texture'), ...library.sprites.paths];
      return assetField(
        label,
        { paths, canShow: true },
        editor,
        targets,
        (c) => get(c) as string | null,
        (c, path) => {
          if (key === 'image') c.setProperties({ image: path, spriteFrame: 0 });
          else set(c, path);
        },
      );
    }
    const choices = uiChoices[key];
    if (choices)
      return selectField(
        label,
        choices.map((value) => ({ value, label: labelFromName(value) })),
        targets,
        (c) => get(c) as string,
        set,
        history,
      );
    if (typeof initial === 'boolean')
      return checkboxField(label, targets, (c) => Boolean(get(c)), set, history);
    if (typeof initial === 'number')
      return numberField(
        label,
        targets,
        (c) => Number(get(c)),
        (c, value) => set(c, limit(value)),
        history,
        range,
      );
    if (Array.isArray(initial)) {
      const values = (c: WorldUiComponent) => get(c) as number[];
      if (key === 'color' || key.endsWith('Tint'))
        return colorField(label, targets, values, set, history);
      return vectorField(
        label,
        initial.length,
        targets,
        values,
        (c, value) => set(c, value.map(limit)),
        history,
      );
    }
    return textField(label, targets, (c) => get(c) as string, set, history);
  };
  return targets[0]!.propertyNames
    .filter((key) => key !== 'enabled')
    .map((property) =>
      visibleIf(() => targets.some((c) => applicable(c, property)), {
        ...fieldFor(property),
        property,
      }),
    );
}
