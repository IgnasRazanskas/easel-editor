import type { Editor } from '../core/editor';
import { h } from './dom';
import { parseHexColor, toHexColor } from './fields';
import { settingsDialog, field, choice } from './settings-dialog';

function number(
  label: string,
  value: number,
  set: (n: number) => void,
  min: number | null = 0,
  max?: number,
): HTMLElement {
  const input = h('input', { attrs: { type: 'number', step: max ? '1' : 'any', required: '' } });
  if (min !== null) input.min = String(min);
  if (max !== undefined) input.max = String(max);
  input.value = String(value);
  input.addEventListener('input', () => set(input.valueAsNumber));
  return field(label, input);
}

function color(label: string, value: number[], set: (rgb: number[]) => void): HTMLElement {
  const input = h('input', { attrs: { type: 'color', value: toHexColor(value) } });
  input.addEventListener('input', () => set(parseHexColor(input.value)));
  return field(label, input);
}

export function openSceneSettings(editor: Editor): void {
  const { scene } = editor;
  const draft = scene.settings;
  const paths = editor.library.pathsOfType('texture');
  const faces = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'].map((axis, i) => {
    const current = draft.skybox[i] ?? '';
    const options: Record<string, string> = {
      '': 'None',
      ...Object.fromEntries(paths.map((path) => [path, path])),
    };
    if (current && !paths.includes(current)) options[current] = 'Missing (' + current + ')';
    return choice(axis, current, options, (v) => (draft.skybox[i] = v || null));
  });
  const resolutions = Object.fromEntries(
    [256, 512, 1024, 2048, 4096, 8192].map((n) => [n, String(n)]),
  );
  settingsDialog(
    'Scene Settings',
    {
      Lighting: [
        color('Ambient Light', draft.ambientLight, (v) => (draft.ambientLight = v)),
        number('Exposure', draft.exposure, (v) => (draft.exposure = v)),
        choice(
          'Tone Mapping',
          draft.toneMapping,
          {
            linear: 'Linear',
            filmic: 'Filmic',
            hejl: 'Hejl',
            aces: 'ACES',
            aces2: 'ACES 2',
            neutral: 'Neutral',
            none: 'None',
          },
          (v) => (draft.toneMapping = v),
        ),
        choice('Gamma', draft.gamma, { none: 'None', srgb: 'sRGB' }, (v) => (draft.gamma = v)),
        h('h3', { text: 'Fog' }),
        choice(
          'Fog',
          draft.fog,
          { none: 'None', linear: 'Linear', exp: 'Exponential', exp2: 'Exponential squared' },
          (v) => (draft.fog = v),
        ),
        color('Fog Color', draft.fogColor, (v) => (draft.fogColor = v)),
        number('Linear Start', draft.fogStart, (v) => (draft.fogStart = v)),
        number('Linear End', draft.fogEnd, (v) => (draft.fogEnd = v)),
        number('Density', draft.fogDensity, (v) => (draft.fogDensity = v)),
      ],
      Skybox: [
        h('p', {
          text: 'Choose six square images of the same size. Leave any face empty to turn off the skybox.',
        }),
        ...faces,
        number('Intensity', draft.skyboxIntensity, (v) => (draft.skyboxIntensity = v)),
        number('Rotation (° Y)', draft.skyboxRotation, (v) => (draft.skyboxRotation = v), null),
      ],
      'Clustered Lighting': [
        ...['X', 'Y', 'Z'].map((axis, i) =>
          number('Cells ' + axis, draft.cells[i]!, (v) => (draft.cells[i] = v), 1, 32),
        ),
        number('Max Lights', draft.maxLights, (v) => (draft.maxLights = v), 1, 65535),
        number(
          'Lights per Cell',
          draft.maxLightsPerCell,
          (v) => (draft.maxLightsPerCell = v),
          1,
          255,
        ),
        choice(
          'Shadow Atlas',
          String(draft.shadowAtlasResolution),
          resolutions,
          (v) => (draft.shadowAtlasResolution = Number(v)),
        ),
        choice(
          'Cookie Atlas',
          String(draft.cookieAtlasResolution),
          resolutions,
          (v) => (draft.cookieAtlasResolution = Number(v)),
        ),
        choice(
          'Shadow Type',
          draft.shadowType,
          { pcf1: 'PCF 1', pcf3: 'PCF 3', pcf5: 'PCF 5' },
          (v) => (draft.shadowType = v),
        ),
      ],
    },
    'Apply',
    () => {
      if (scene !== editor.scene)
        throw new Error('The active scene changed. Reopen Scene Settings.');
      editor.history.transact('Scene Settings', () => scene.setSettings(draft));
    },
  );
}
