import {
  uiChoices,
  uiRanges,
  uiReferences,
  type WorldUiComponent,
} from '../core/components/world-ui';
import { objectField } from './object-field';
import type { Editor } from '../core/editor';
import { labelFromName } from '../core/naming';
import type { ProjectLibrary } from '../core/project-library';
import { moveAnchor, type AnchoredElement, type Quad } from '../core/ui-anchors';
import { assetField } from './asset-field';
import { h } from './dom';
import {
  checkboxField,
  colorField,
  fieldRow,
  gradientField,
  numberField,
  selectField,
  sharedValue,
  textField,
  vectorField,
  visibleIf,
  type Field,
  type VectorPart,
} from './fields';
import { frameField } from './frame-field';

/** What only a text has. */
const TEXT_FIELDS = new Set([
  'font',
  'fontSize',
  'lineHeight',
  'letterSpacing',
  'alignment',
  'text',
  'key',
  'wrapLines',
  'autoSize',
  'minFontSize',
  'maxLines',
  'outlineColor',
  'outlineThickness',
  'shadowColor',
  'shadowOffset',
  'shadowSoftness',
]);

/** Round corners, borders and gradients. */
const SHAPE_FIELDS = new Set([
  'cornerRadius',
  'borderWidth',
  'borderColor',
  'gradient',
  'gradientColor',
]);

/** Whether both of its colors are to be seen. */
function hasGradient(component: WorldUiComponent, library: ProjectLibrary): boolean {
  return (
    component.getProperty('gradient') !== 'none' && hasShapeField(component, 'gradient', library)
  );
}

const GRADIENTS: Record<string, string> = {
  none: 'None',
  vertical: 'Top to Bottom',
  horizontal: 'Left to Right',
};

const CORNERS: readonly VectorPart[] = [
  { mark: '◜', name: 'Top Left' },
  { mark: '◝', name: 'Top Right' },
  { mark: '◞', name: 'Bottom Right' },
  { mark: '◟', name: 'Bottom Left' },
];

function hasShapeField(component: WorldUiComponent, key: string, library: ProjectLibrary): boolean {
  const kind = component.getProperty('kind');
  if (kind === 'group' || (kind === 'text' && !key.startsWith('gradient'))) return false;
  if (kind === 'image') {
    // The corners of a 9-patch are in its image, and a mask only cuts.
    const image = component.getProperty('image');
    const sprite = typeof image === 'string' ? library.sprites.get(image) : undefined;
    if ((sprite?.mode ?? 'simple') !== 'simple') return false;
    if (component.getProperty('mask') === true && key !== 'cornerRadius') return false;
  }
  if (key === 'borderColor') return Number(component.getProperty('borderWidth')) > 0;
  return true;
}

function applicable(component: WorldUiComponent, key: string, library: ProjectLibrary): boolean {
  if (key === 'bounceAmount') return component.getProperty('scrollMode') === 'bounce';
  if (key === 'mouseWheelSensitivity') return !!component.getProperty('useMouseWheel');
  if (key === 'scaleBlend') return component.getProperty('space') === 'overlay';
  if (component.type !== 'element') return true;
  const kind = component.getProperty('kind');
  if (TEXT_FIELDS.has(key) && kind !== 'text') return false;
  if (key === 'minFontSize') return component.getProperty('autoSize') === true;
  // Without Auto Size, the rest of the text would go on beyond the Element.
  if (key === 'maxLines') {
    return (
      component.getProperty('autoSize') === true && component.getProperty('wrapLines') === true
    );
  }
  if (SHAPE_FIELDS.has(key)) return hasShapeField(component, key, library);
  if (key === 'image' || key === 'mask') return kind === 'image';
  if (key === 'spriteFrame') {
    const image = component.getProperty('image');
    return kind === 'image' && typeof image === 'string' && image.endsWith('.sprite.json');
  }
  // With a gradient there is a field for both of its colors instead.
  if (key === 'color') return kind !== 'group' && !hasGradient(component, library);
  const [left, bottom, right, top] = component.getProperty('anchor') as number[];
  if (key === 'margin') return left !== right || bottom !== top;
  if (key === 'width') return left === right;
  if (key === 'height') return bottom === top;
  return true;
}

/** Where a preset puts an axis: the two anchors and the pivot, from the left or the bottom. */
type AnchorSpan = readonly [name: string, low: number, high: number, pivot: number];

const COLUMNS: readonly AnchorSpan[] = [
  ['Left', 0, 0, 0],
  ['Center', 0.5, 0.5, 0.5],
  ['Right', 1, 1, 1],
  ['Stretch', 0, 1, 0.5],
];
const ROWS: readonly AnchorSpan[] = [
  ['Top', 1, 1, 1],
  ['Middle', 0.5, 0.5, 0.5],
  ['Bottom', 0, 0, 0],
  ['Stretch', 0, 1, 0.5],
];

const KEEP_HINT = 'Ctrl+click: move only the anchor, and leave the Element where it is';

function presetName(column: AnchorSpan, row: AnchorSpan): string {
  if (column[0] === 'Stretch' && row[0] === 'Stretch') return 'Stretch All';
  if (column[0] === 'Stretch') return `${row[0]}, Stretch Width`;
  if (row[0] === 'Stretch') return `${column[0]}, Stretch Height`;
  return `${row[0]} ${column[0]}`;
}

/** A small picture of the parent with the part of it the Element takes. */
function presetIcon([, left, right]: AnchorSpan, [, bottom, top]: AnchorSpan): HTMLElement {
  const place = (low: number, high: number) => {
    const size = low === high ? 0.4 : 1;
    return { start: `${low === high ? low * (1 - size) * 100 : 0}%`, size: `${size * 100}%` };
  };
  const x = place(left, right);
  const y = place(bottom, top);
  const mark = h('span', { class: 'anchor-preset-mark' });
  Object.assign(mark.style, { left: x.start, width: x.size, bottom: y.start, height: y.size });
  return h('span', { class: 'anchor-preset-icon' }, mark);
}

/** Gives an Element another anchor, and leaves it where it is. */
function changeAnchor(editor: Editor, target: WorldUiComponent, anchor: Quad): void {
  const object = target.gameObject;
  const place = object && editor.placeOfUi(object);
  if (!place) return target.setProperty('anchor', [...anchor]);
  const element = {
    anchor: target.getProperty('anchor') as Quad,
    pivot: target.getProperty('pivot') as AnchoredElement['pivot'],
    margin: target.getProperty('margin') as Quad,
    position: object.transform.position,
  };
  const { properties, position } = moveAnchor(element, place, anchor);
  target.setProperties(properties);
  object.transform.setPosition(position);
}

/**
 * Buttons that put an Element in a corner, on an edge or in the middle of its parent, or stretch
 * it over the parent. They set the anchor and pivot, clear the margin and move it to the anchor.
 * With `Ctrl` only the anchor goes there, and the Element stays where it is.
 */
function anchorPresetField(editor: Editor, targets: readonly WorldUiComponent[]): Field {
  const buttons = ROWS.flatMap((row) =>
    COLUMNS.map((column) => {
      const name = presetName(column, row);
      const anchor = [column[1], row[1], column[2], row[2]] as const;
      const title = `${name}\n${KEEP_HINT}`;
      const button = h(
        'button',
        { class: 'anchor-preset', attrs: { type: 'button', title, 'aria-label': name } },
        presetIcon(column, row),
      );
      button.addEventListener('click', (e) => {
        if (e.ctrlKey || e.metaKey) {
          editor.history.transact('Move Anchor', () => {
            for (const target of targets) changeAnchor(editor, target, anchor);
          });
          return;
        }
        editor.history.transact('Anchor Preset', () => {
          for (const target of targets) {
            target.setProperties({
              anchor: [...anchor],
              pivot: [column[3], row[3]],
              margin: [0, 0, 0, 0],
            });
            const transform = target.gameObject?.transform;
            if (transform) transform.setPosition([0, 0, transform.position[2]]);
          }
        });
      });
      return { button, anchor };
    }),
  );
  const refresh = (): void => {
    for (const { button, anchor } of buttons) {
      const active = targets.every((target) =>
        (target.getProperty('anchor') as number[]).every((value, i) => value === anchor[i]),
      );
      button.setAttribute('aria-pressed', String(active));
    }
  };
  refresh();
  const grid = h('div', { class: 'anchor-presets' }, ...buttons.map(({ button }) => button));
  return { element: fieldRow('Anchor Preset', grid), refresh };
}

/** One number for all corners of an image, and one for each of them. */
function cornerFields(editor: Editor, targets: readonly WorldUiComponent[]): Field[] {
  const { history } = editor;
  const radii = (c: WorldUiComponent) => c.getProperty('cornerRadius') as number[];
  const corners = targets.flatMap((component) => CORNERS.map((_, i) => ({ component, i })));
  const all = numberField(
    'Corner Radius',
    corners,
    ({ component, i }) => radii(component)[i]!,
    ({ component, i }, radius) =>
      component.setProperty('cornerRadius', radii(component).with(i, radius)),
    history,
    uiRanges['cornerRadius'],
  );
  const each = vectorField(
    'Each Corner',
    CORNERS.length,
    targets,
    radii,
    (c, value) =>
      c.setProperty(
        'cornerRadius',
        value.map((radius) => Math.max(0, radius)),
      ),
    history,
    CORNERS,
  );
  return [all, each];
}

/** Both colors of a gradient, with a name that says where they are. */
function gradientColors(editor: Editor, targets: readonly WorldUiComponent[]): Field {
  const keys = ['color', 'gradientColor'] as const;
  const colorsOf = (c: WorldUiComponent) =>
    keys.map((key) => c.getProperty(key) as number[]) as [number[], number[]];
  const names = (): [string, string] => {
    const shown = targets.filter((c) => hasGradient(c, editor.library));
    const direction = sharedValue(shown, (c) => c.getProperty('gradient'));
    if (direction === undefined) return ['Start', 'End'];
    return direction === 'horizontal' ? ['Left', 'Right'] : ['Top', 'Bottom'];
  };
  const field = gradientField(
    'Colors',
    names,
    targets,
    colorsOf,
    (c, i, value) => c.setProperty(keys[i]!, value),
    editor.history,
  );
  const isShown = () => targets.some((c) => hasGradient(c, editor.library));
  return visibleIf(isShown, { ...field, property: keys });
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
        key === 'image'
          ? (c, { sprite, frame }) => c.setProperties({ image: sprite, spriteFrame: frame })
          : undefined,
      );
    }
    if (key === 'spriteFrame')
      return frameField(
        label,
        editor,
        targets,
        (c) => c.getProperty('image') as string | null,
        (c) => get(c) as number | string,
        set,
      );
    const choices = uiChoices[key];
    if (choices)
      return selectField(
        label,
        choices.map((value) => ({
          value,
          label: (key === 'gradient' && GRADIENTS[value]) || labelFromName(value),
        })),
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
      if (/(color|tint)$/i.test(key)) return colorField(label, targets, values, set, history);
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
  // The gradient belongs to the color, and has a field for both colors.
  const names = targets[0]!.propertyNames.filter(
    (key) => key !== 'enabled' && !key.startsWith('gradient'),
  );
  return names
    .flatMap((key) => (key === 'color' ? [key, 'gradientColor', 'gradient'] : [key]))
    .flatMap((property) => {
      if (property === 'gradientColor') return [gradientColors(editor, targets)];
      const isShown = () => targets.some((c) => applicable(c, property, library));
      const fields =
        property === 'cornerRadius' ? cornerFields(editor, targets) : [fieldFor(property)];
      const shown = fields.map((field) => visibleIf(isShown, { ...field, property }));
      return property === 'anchor' ? [anchorPresetField(editor, targets), ...shown] : shown;
    });
}
