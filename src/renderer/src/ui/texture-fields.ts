import {
  textureSettingsOf,
  type TextureFilter,
  type TextureSettings,
  type TextureWrap,
} from '../../../shared/texture-settings';
import type { Editor } from '../core/editor';
import { checkboxField, groupField, numberField, selectField, type Field } from './fields';

const FILTER_LABELS: Record<TextureFilter, string> = {
  nearest: 'Nearest (sharp pixels)',
  bilinear: 'Bilinear',
  trilinear: 'Trilinear',
};

const WRAP_LABELS: Record<TextureWrap, string> = {
  repeat: 'Repeat',
  clamp: 'Clamp',
  mirror: 'Mirror',
};

const COLOR_LABELS = { auto: 'Automatic', true: 'Yes', false: 'No' };

/** Inspector fields for how images are turned into textures. They are saved by themselves. */
export function textureFields(editor: Editor, paths: readonly string[]): Field[] {
  const { library, history } = editor;
  const get = (path: string): TextureSettings => textureSettingsOf(library.textureSettings, path);
  const change = (path: string, values: Partial<TextureSettings>): void =>
    library.changeTextureSettings([path], values, history);
  const choice = (
    label: string,
    labels: Readonly<Record<string, string>>,
    read: (settings: TextureSettings) => string,
    write: (value: string) => Partial<TextureSettings>,
  ): Field =>
    selectField(
      label,
      Object.entries(labels).map(([value, text]) => ({ value, label: text })),
      paths,
      (path) => read(get(path)),
      (path, value) => change(path, write(value)),
      history,
    );

  const srgb = choice(
    'Holds Colors (sRGB)',
    COLOR_LABELS,
    (settings) => String(settings.srgb),
    (value) => ({ srgb: value === 'auto' ? 'auto' : value === 'true' }),
  );
  srgb.element.title =
    'Automatic: yes for images that materials use as color or emissive map, no for data.';
  const wrap = (label: string, field: 'wrapU' | 'wrapV'): Field =>
    choice(
      label,
      WRAP_LABELS,
      (settings) => settings[field],
      (value) => ({ [field]: value }),
    );

  return [
    groupField('Texture Settings', [
      srgb,
      choice(
        'Filter',
        FILTER_LABELS,
        ({ filter }) => filter,
        (value) => ({ filter: value as TextureFilter }),
      ),
      wrap('Wrap U', 'wrapU'),
      wrap('Wrap V', 'wrapV'),
      checkboxField(
        'Mipmaps',
        paths,
        (path) => get(path).mipmaps,
        (path, mipmaps) => change(path, { mipmaps }),
        history,
      ),
      numberField(
        'Anisotropy',
        paths,
        (path) => get(path).anisotropy,
        (path, value) => change(path, { anisotropy: Math.round(value) }),
        history,
        { min: 1, max: 16, step: 1, slider: true },
      ),
    ]),
  ];
}
