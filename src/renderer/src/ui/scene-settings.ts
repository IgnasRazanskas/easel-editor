import type { SceneSettings } from '../../../main/projects/template/src/easel/lighting.js';
import type { Editor } from '../core/editor';
import { h } from './dom';
import { parseHexColor, toHexColor } from './fields';
import { settingsDialog, field, choice, button } from './settings-dialog';

function number(
  label: string,
  value: number,
  set: (n: number) => void,
  min: number | null = 0,
  max?: number,
  step = max === undefined ? 'any' : '1',
): HTMLElement {
  const input = h('input', { attrs: { type: 'number', step, required: '' } });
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

export function openSceneSettings(
  editor: Editor,
  bake: (settings: SceneSettings) => Promise<string>,
): void {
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
  const mapPath = h('p', { text: draft.lightmap ?? 'No lightmaps applied.' });
  mapPath.style.overflowWrap = 'anywhere';
  const clear = button('Clear Lightmaps', () => {
    draft.lightmap = null;
    mapPath.textContent = 'Apply to remove lightmaps from this scene.';
    clear.disabled = true;
  });
  clear.disabled = !draft.lightmap;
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
      Physics: ['X', 'Y', 'Z'].map((axis, i) =>
        number('Gravity ' + axis, draft.gravity[i]!, (v) => (draft.gravity[i] = v), null),
      ),
      Skybox: [
        h('p', {
          text: 'Choose six square images of the same size. Leave any face empty to turn off the skybox.',
        }),
        ...faces,
        number('Intensity', draft.skyboxIntensity, (v) => (draft.skyboxIntensity = v)),
        number('Rotation (° Y)', draft.skyboxRotation, (v) => (draft.skyboxRotation = v), null),
      ],
      Baking: [
        h('p', {
          text: 'Mark static lights with Bake and static meshes with Lightmapped. Bake saves light and ambient occlusion, then applies these scene settings.',
        }),
        number(
          'Texels per Unit',
          draft.lightmapSizeMultiplier,
          (v) => (draft.lightmapSizeMultiplier = v),
          1,
          128,
        ),
        choice(
          'Max Resolution',
          String(draft.lightmapMaxResolution),
          Object.fromEntries([64, 128, 256, 512, 1024].map((n) => [n, String(n)])),
          (v) => (draft.lightmapMaxResolution = Number(v)),
        ),
        number(
          'AO Samples',
          draft.ambientBakeNumSamples,
          (v) => (draft.ambientBakeNumSamples = v),
          2,
          64,
        ),
        mapPath,
        h(
          'div',
          { class: 'game-row' },
          h('button', {
            text: 'Bake Lightmaps',
            attrs: { type: 'submit', value: 'bake', 'data-busy': 'Baking lightmaps…' },
          }),
          clear,
        ),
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
      GSplat: [
        choice(
          'Splat Sorting',
          draft.gsplatRenderer,
          { auto: 'Auto', cpu: 'CPU', gpu: 'GPU (WebGPU)' },
          (v) => (draft.gsplatRenderer = v),
        ),
        number('Min Pixel Size', draft.gsplatMinPixelSize, (v) => (draft.gsplatMinPixelSize = v)),
        number(
          'Min Contribution (GPU)',
          draft.gsplatMinContribution,
          (v) => (draft.gsplatMinContribution = v),
        ),
        number(
          'Opacity Cutoff',
          draft.gsplatAlphaClipForward,
          (v) => (draft.gsplatAlphaClipForward = v),
          0,
          1,
          'any',
        ),
      ],
    },
    'Apply',
    async (action) => {
      if (scene !== editor.scene)
        throw new Error('The active scene changed. Reopen Scene Settings.');
      if (action === 'bake') draft.lightmap = await bake(draft);
      if (scene === editor.scene)
        editor.history.transact(action === 'bake' ? 'Bake Lightmaps' : 'Scene Settings', () =>
          scene.setSettings(draft),
        );
    },
  );
}
