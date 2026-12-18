import {
  DEFAULT_MATERIAL,
  MATERIAL_MAPS,
  type BlendMode,
  type MapChannel,
  type MaterialData,
  type MaterialMap,
} from '../../../shared/materials';
import type { Editor } from '../core/editor';
import { assetField } from './asset-field';
import {
  checkboxField,
  colorField,
  groupField,
  numberField,
  selectField,
  vectorField,
  visibleIf,
  type Field,
} from './fields';

/** The names of the fields whose value is of a type. */
type FieldsOf<T> = {
  [K in keyof MaterialData]: MaterialData[K] extends T ? K : never;
}[keyof MaterialData];

const BLEND_LABELS: Record<BlendMode, string> = {
  opaque: 'Opaque',
  alpha: 'Alpha (glass)',
  additive: 'Additive (fire, light)',
  multiply: 'Multiply (darkens)',
};

const CHANNEL_LABELS: Record<MapChannel, string> = {
  r: 'Red',
  g: 'Green',
  b: 'Blue',
  a: 'Alpha',
};

const MAP_LABELS: Record<MaterialMap, string> = {
  colorMap: 'Color Map',
  opacityMap: 'Opacity Map',
  normalMap: 'Normal Map',
  metalnessMap: 'Metalness Map',
  glossMap: 'Gloss Map',
  occlusionMap: 'Occlusion Map',
  emissiveMap: 'Emissive Map',
};

/**
 * Inspector fields of material files. They are saved by themselves, and everything that uses them
 * changes at once. Fields that make no difference to the selected materials are hidden.
 */
export function materialFields(editor: Editor, paths: readonly string[]): Field[] {
  const { library, history } = editor;
  const images = library.pathsOfType('texture');
  const get = (path: string): Readonly<MaterialData> =>
    library.materials.get(path) ?? DEFAULT_MATERIAL;
  const change = (path: string, values: Partial<MaterialData>): void =>
    library.materials.change(path, values, history);
  const some = (test: (material: Readonly<MaterialData>) => boolean) => (): boolean =>
    paths.some((path) => test(get(path)));

  const color = (label: string, field: 'color' | 'emissive'): Field =>
    colorField(
      label,
      paths,
      (path) => get(path)[field],
      (path, value) => change(path, { [field]: value }),
      history,
    );
  const toggle = (label: string, field: FieldsOf<boolean>): Field =>
    checkboxField(
      label,
      paths,
      (path) => get(path)[field],
      (path, value) => change(path, { [field]: value }),
      history,
    );
  const number = (label: string, field: FieldsOf<number>, max?: number): Field =>
    numberField(
      label,
      paths,
      (path) => get(path)[field],
      (path, value) => change(path, { [field]: value }),
      history,
      { min: 0, max, slider: max !== undefined },
    );
  const pair = (label: string, field: 'tiling' | 'offset'): Field =>
    vectorField(
      label,
      2,
      paths,
      (path) => get(path)[field],
      (path, value) => change(path, { [field]: value }),
      history,
    );
  /** @param visible What to change along with a new image, so that it can be seen. */
  const map = (
    field: MaterialMap,
    visible: (material: Readonly<MaterialData>) => Partial<MaterialData> = () => ({}),
  ): Field =>
    assetField(
      MAP_LABELS[field],
      { paths: images, canShow: true },
      editor,
      paths,
      (path) => get(path)[field],
      (path, image) => {
        const isNew = image !== null && get(path)[field] === null;
        change(path, { ...(isNew ? visible(get(path)) : {}), [field]: image });
      },
    );
  const channel = (label: string, field: FieldsOf<MapChannel>, of: MaterialMap): Field =>
    visibleIf(
      some((material) => material[of] !== null),
      selectField(
        label,
        Object.entries(CHANNEL_LABELS).map(([value, text]) => ({ value, label: text })),
        paths,
        (path) => get(path)[field],
        (path, value) => change(path, { [field]: value }),
        history,
      ),
    );
  const isLit = some((material) => !material.unlit);
  const isSeeThrough = some(({ blend, alphaTest }) => blend !== 'opaque' || alphaTest > 0);

  const blend = selectField(
    'Blending',
    Object.entries(BLEND_LABELS).map(([value, label]) => ({ value, label })),
    paths,
    (path) => get(path).blend,
    (path, value) => change(path, { blend: value as BlendMode }),
    history,
  );
  const secondUv = MATERIAL_MAPS.map((field) =>
    visibleIf(
      some((material) => material[field] !== null),
      checkboxField(
        `${MAP_LABELS[field]} Uses UV 2`,
        paths,
        (path) => get(path).secondUv.includes(field),
        (path, isOn) => {
          const others = get(path).secondUv.filter((name) => name !== field);
          change(path, { secondUv: isOn ? [...others, field] : others });
        },
        history,
      ),
    ),
  );

  return [
    groupField('Color', [color('Color', 'color'), map('colorMap'), toggle('Unlit', 'unlit')]),
    visibleIf(
      isLit,
      groupField('Surface', [
        number('Metalness', 'metalness', 1),
        // The map is multiplied by it.
        map('metalnessMap', ({ metalness }) => (metalness === 0 ? { metalness: 1 } : {})),
        channel('Metalness Channel', 'metalnessChannel', 'metalnessMap'),
        number('Gloss', 'gloss', 1),
        map('glossMap'),
        channel('Gloss Channel', 'glossChannel', 'glossMap'),
        toggle('Gloss Is Roughness', 'glossInvert'),
        map('normalMap'),
        visibleIf(
          some(({ normalMap }) => normalMap !== null),
          number('Normal Strength', 'normalStrength'),
        ),
        map('occlusionMap'),
        channel('Occlusion Channel', 'occlusionChannel', 'occlusionMap'),
      ]),
    ),
    visibleIf(
      isLit,
      groupField('Emissive', [
        color('Emissive', 'emissive'),
        // Multiplied too, so with black it would not be seen.
        map('emissiveMap', ({ emissive }) =>
          emissive.every((part) => part === 0) ? { emissive: [1, 1, 1] } : {},
        ),
        number('Emissive Intensity', 'emissiveIntensity'),
      ]),
    ),
    groupField('Transparency', [
      blend,
      number('Alpha Test', 'alphaTest', 1),
      visibleIf(isSeeThrough, number('Opacity', 'opacity', 1)),
      visibleIf(isSeeThrough, map('opacityMap')),
      visibleIf(isSeeThrough, channel('Opacity Channel', 'opacityChannel', 'opacityMap')),
      toggle('Two Sided', 'twoSided'),
    ]),
    groupField('Images', [pair('Tiling', 'tiling'), pair('Offset', 'offset'), ...secondUv]),
  ];
}
