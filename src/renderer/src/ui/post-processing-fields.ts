import {
  DEFAULT_POST_PROCESSING,
  EFFECT_NAMES,
  effectFields,
  type EffectName,
  type PostProcessingSettings,
} from '../../../shared/post-processing';
import type { Editor } from '../core/editor';
import { labelFromName } from '../core/naming';
import {
  checkboxField,
  colorField,
  groupField,
  numberField,
  visibleIf,
  type Field,
} from './fields';

const EFFECT_LABELS: Record<EffectName, string> = {
  bloom: 'Bloom',
  colorGrading: 'Color Grading',
  vignette: 'Vignette',
  filmGrain: 'Film Grain',
  depthOfField: 'Depth of Field',
  ambientOcclusion: 'Ambient Occlusion',
};

/** Numbers up to this have a slider. It would be useless for distances in the scene. */
const MAX_SLIDER = 20;

/**
 * Inspector fields of post-processing profiles. They are saved by themselves, and all cameras with
 * the profile change at once. An effect shows its settings while it is on.
 */
export function postProcessingFields(editor: Editor, paths: readonly string[]): Field[] {
  return EFFECT_NAMES.map((effect) => effectGroup(editor, paths, effect));
}

function effectGroup(
  { library: { postProcessing }, history }: Editor,
  paths: readonly string[],
  effect: EffectName,
): Field {
  const profileOf = (path: string): Readonly<PostProcessingSettings> =>
    postProcessing.get(path) ?? DEFAULT_POST_PROCESSING;
  const settingsOf = (path: string): Record<string, unknown> => ({ ...profileOf(path)[effect] });
  const change = (path: string, name: string, value: unknown): void =>
    postProcessing.change(path, { [effect]: { ...settingsOf(path), [name]: value } }, history);
  const toggle = (label: string, name: string): Field =>
    checkboxField(
      label,
      paths,
      (path) => settingsOf(path)[name] === true,
      (path, value) => change(path, name, value),
      history,
    );

  const isOn = (): boolean => paths.some((path) => profileOf(path)[effect].enabled);
  const settings = effectFields(effect).map(([name, { value: fallback, min, max }]) => {
    const label = labelFromName(name);
    if (typeof fallback === 'boolean') return toggle(label, name);
    if (typeof fallback !== 'number') {
      return colorField(
        label,
        paths,
        (path) => settingsOf(path)[name] as number[],
        (path, value) => change(path, name, value),
        history,
      );
    }
    return numberField(
      label,
      paths,
      (path) => settingsOf(path)[name] as number,
      (path, value) => change(path, name, value),
      history,
      { min, max, slider: max !== undefined && max <= MAX_SLIDER },
    );
  });
  return groupField(EFFECT_LABELS[effect], [
    toggle('Enabled', 'enabled'),
    ...settings.map((field) => visibleIf(isOn, field)),
  ]);
}
