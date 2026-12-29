import {
  FONT_SETTING_RANGES,
  fontSettingsOf,
  type FontSettings,
} from '../../../shared/font-settings';
import type { Editor } from '../core/editor';
import { assetField } from './asset-field';
import { checkboxField, groupField, numberField, visibleIf, type Field } from './fields';

/** How many fonts one can fall back to here. More of them in the file stay. */
const FALLBACKS = 8;

const TIPS: Readonly<Record<string, string>> = {
  'Letter Spacing': 'Added between letters. 0.1 is a tenth of the font size.',
  'Line Spacing': 'The Line Height of every text is multiplied with it.',
  'Vertical Offset':
    'Moves the letters up, or down below 0, for fonts that are not in the middle of a button.',
  Weight: 'Makes the letters thicker, or thinner below 0.',
  Kerning: 'Moves pairs such as AV closer together, if the font says so.',
};

/** Inspector fields for what all texts with a font have in common. They are saved with Save. */
export function fontFields(editor: Editor, paths: readonly string[]): Field[] {
  const { library, history } = editor;
  const get = (path: string): FontSettings => fontSettingsOf(library.fontSettings, path);
  const change = (path: string, values: Partial<FontSettings>): void =>
    library.changeFontSettings([path], values, history);
  const number = (label: string, key: keyof typeof FONT_SETTING_RANGES, slider = false): Field =>
    numberField(
      label,
      paths,
      (path) => get(path)[key],
      (path, value) => change(path, { [key]: value }),
      history,
      { ...FONT_SETTING_RANGES[key], slider },
    );
  // There is one more than the fonts that are chosen, for the next one.
  const others = library.pathsOfType('font').filter((path) => !paths.includes(path));
  const fallbacks = Array.from({ length: FALLBACKS }, (_, i) =>
    visibleIf(
      () => i <= Math.max(...paths.map((path) => get(path).fallbacks.length)),
      assetField(
        `Fallback Font ${i + 1}`,
        { paths: others, canShow: true },
        editor,
        paths,
        (path) => get(path).fallbacks[i] ?? null,
        (path, font) => {
          const next = [...get(path).fallbacks];
          next.splice(i, 1, ...(font === null ? [] : [font]));
          change(path, { fallbacks: next });
        },
      ),
    ),
  );
  for (const { element } of fallbacks) {
    element.title =
      'For the letters that this font does not have. The first one that has them counts.';
  }
  const fields: [string, Field][] = [
    ['Letter Spacing', number('Letter Spacing', 'letterSpacing')],
    ['Line Spacing', number('Line Spacing', 'lineSpacing')],
    ['Vertical Offset', number('Vertical Offset', 'verticalOffset')],
    ['Weight', number('Weight', 'weight', true)],
    [
      'Kerning',
      checkboxField(
        'Kerning',
        paths,
        (path) => get(path).kerning,
        (path, kerning) => change(path, { kerning }),
        history,
      ),
    ],
  ];
  for (const [label, { element }] of fields) element.title = TIPS[label]!;
  return [groupField('Font Settings', [...fields.map(([, field]) => field), ...fallbacks])];
}
