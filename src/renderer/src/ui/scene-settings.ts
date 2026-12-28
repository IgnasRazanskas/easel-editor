import type { SceneSettings } from '../../../main/projects/template/src/easel/lighting.js';
import type { Editor } from '../core/editor';
import { h } from './dom';
import { colorInput, NO_STEPS, toHexColor } from './fields';
import { changeTracker, isSame, markChanged } from './settings-changes';
import { savedTabsDialog, field, choice, button, type SettingsTab } from './settings-dialog';

/** The controls of a tab, and how many changes they hold. */
type TabContent = Pick<SettingsTab, 'fields' | 'changes'>;

/** A field that shows the setting of this name, or one number or face of it. */
type Setting = (key: keyof SceneSettings, element: HTMLElement, index?: number) => HTMLElement;

const TONE_MAPPINGS = {
  linear: 'Linear',
  filmic: 'Filmic',
  hejl: 'Hejl',
  aces: 'ACES',
  aces2: 'ACES 2',
  neutral: 'Neutral',
  none: 'None',
};

const FOGS = { none: 'None', linear: 'Linear', exp: 'Exponential', exp2: 'Exponential squared' };

const RESOLUTIONS = Object.fromEntries(
  [256, 512, 1024, 2048, 4096, 8192].map((n) => [n, String(n)]),
);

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

function color(label: string, saved: number[], set: (rgb: number[]) => void): HTMLElement {
  const savedHex = toHexColor(saved);
  const draft = { rgb: [...saved] };
  const { input } = colorInput(
    label,
    [draft],
    ({ rgb }) => rgb,
    (_draft, rgb) => {
      // The picker rounds, so picking the saved color again brings back the exact saved value.
      draft.rgb = toHexColor(rgb) === savedHex ? [...saved] : rgb;
      set(draft.rgb);
      // Not all of the picker is made of inputs, and the dialog has to count the change.
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
    NO_STEPS,
  );
  // Not a label, as a click anywhere in the picker would then also click the swatch.
  return h('div', { class: 'color-setting' }, h('span', { text: label }), input);
}

/**
 * Each tab is saved on its own, as one undoable change. A tab works on its own draft, and saving
 * sets only its settings on the scene.
 */
export function openSceneSettings(
  editor: Editor,
  bake: (settings: SceneSettings) => Promise<string>,
): void {
  const { scene } = editor;
  const checkScene = (): void => {
    if (scene !== editor.scene) throw new Error('The active scene changed. Reopen Scene Settings.');
  };

  const tab =
    (
      keys: readonly (keyof SceneSettings)[],
      build: (draft: SceneSettings, saved: SceneSettings, setting: Setting) => TabContent,
    ) =>
    (): SettingsTab => {
      const saved = scene.settings;
      const draft = structuredClone(saved);
      const tracker = changeTracker();
      const setting: Setting = (key, element, index) =>
        tracker.field(element, () => {
          const value = (from: SceneSettings): unknown =>
            index === undefined ? from[key] : (from[key] as unknown[])[index];
          return !isSame(value(draft), value(saved));
        });
      const content = build(draft, saved, setting);
      return {
        fields: content.fields,
        changes: () => tracker.count() + content.changes(),
        isOutdated: () => keys.some((key) => !isSame(scene.settings[key], saved[key])),
        save: async (action) => {
          checkScene();
          const part: Partial<SceneSettings> = Object.fromEntries(
            keys.map((key) => [key, draft[key]]),
          );
          if (action === 'bake') {
            part.lightmap = await bake({ ...scene.settings, ...part });
            checkScene();
          }
          editor.history.transact(action === 'bake' ? 'Bake Lightmaps' : 'Scene Settings', () =>
            scene.setSettings(part),
          );
        },
      };
    };

  savedTabsDialog('Scene Settings', {
    Lighting: {
      icon: 'light',
      build: tab(
        [
          'ambientLight',
          'exposure',
          'toneMapping',
          'gamma',
          'fog',
          'fogColor',
          'fogStart',
          'fogEnd',
          'fogDensity',
        ],
        lightingFields,
      ),
    },
    Physics: { icon: 'gravity', build: tab(['gravity'], physicsFields) },
    Skybox: {
      icon: 'globalSpace',
      build: tab(['skybox', 'skyboxIntensity', 'skyboxRotation'], (draft, _saved, setting) =>
        skyboxFields(draft, setting, editor.library.pathsOfType('texture')),
      ),
    },
    Baking: {
      icon: 'sparkle',
      build: tab(
        ['lightmap', 'lightmapSizeMultiplier', 'lightmapMaxResolution', 'ambientBakeNumSamples'],
        bakingFields,
      ),
    },
    'Clustered Lighting': {
      icon: 'snapGrid',
      build: tab(
        [
          'cells',
          'maxLights',
          'maxLightsPerCell',
          'shadowAtlasResolution',
          'cookieAtlasResolution',
          'shadowType',
        ],
        clusteredFields,
      ),
    },
    GSplat: {
      icon: 'particles',
      build: tab(
        ['gsplatRenderer', 'gsplatMinPixelSize', 'gsplatMinContribution', 'gsplatAlphaClipForward'],
        gsplatFields,
      ),
    },
  });
}

/** For tabs where every change is in a field that `setting` tracks. */
const tracked = (fields: HTMLElement[]): TabContent => ({ fields, changes: () => 0 });

function lightingFields(draft: SceneSettings, saved: SceneSettings, setting: Setting): TabContent {
  return tracked([
    setting(
      'ambientLight',
      color('Ambient Light', saved.ambientLight, (v) => (draft.ambientLight = v)),
    ),
    setting(
      'exposure',
      number('Exposure', draft.exposure, (v) => (draft.exposure = v)),
    ),
    setting(
      'toneMapping',
      choice('Tone Mapping', draft.toneMapping, TONE_MAPPINGS, (v) => (draft.toneMapping = v)),
    ),
    setting(
      'gamma',
      choice('Gamma', draft.gamma, { none: 'None', srgb: 'sRGB' }, (v) => (draft.gamma = v)),
    ),
    h('h3', { text: 'Fog' }),
    setting(
      'fog',
      choice('Fog', draft.fog, FOGS, (v) => (draft.fog = v)),
    ),
    setting(
      'fogColor',
      color('Fog Color', saved.fogColor, (v) => (draft.fogColor = v)),
    ),
    setting(
      'fogStart',
      number('Linear Start', draft.fogStart, (v) => (draft.fogStart = v)),
    ),
    setting(
      'fogEnd',
      number('Linear End', draft.fogEnd, (v) => (draft.fogEnd = v)),
    ),
    setting(
      'fogDensity',
      number('Density', draft.fogDensity, (v) => (draft.fogDensity = v)),
    ),
  ]);
}

function physicsFields(draft: SceneSettings, _saved: SceneSettings, setting: Setting): TabContent {
  return tracked(
    ['X', 'Y', 'Z'].map((axis, i) =>
      setting(
        'gravity',
        number('Gravity ' + axis, draft.gravity[i]!, (v) => (draft.gravity[i] = v), null),
        i,
      ),
    ),
  );
}

function skyboxFields(draft: SceneSettings, setting: Setting, paths: string[]): TabContent {
  const faces = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'].map((axis, i) => {
    const current = draft.skybox[i] ?? '';
    const options: Record<string, string> = {
      '': 'None',
      ...Object.fromEntries(paths.map((path) => [path, path])),
    };
    if (current && !paths.includes(current)) options[current] = 'Missing (' + current + ')';
    return setting(
      'skybox',
      choice(axis, current, options, (v) => (draft.skybox[i] = v || null)),
      i,
    );
  });
  return tracked([
    h('p', {
      text: 'Choose six square images of the same size. Leave any face empty to turn off the skybox.',
    }),
    ...faces,
    setting(
      'skyboxIntensity',
      number('Intensity', draft.skyboxIntensity, (v) => (draft.skyboxIntensity = v)),
    ),
    setting(
      'skyboxRotation',
      number('Rotation (° Y)', draft.skyboxRotation, (v) => (draft.skyboxRotation = v), null),
    ),
  ]);
}

function bakingFields(draft: SceneSettings, saved: SceneSettings, setting: Setting): TabContent {
  const mapPath = h('p', { text: draft.lightmap ?? 'No lightmaps applied.' });
  mapPath.style.overflowWrap = 'anywhere';
  const clear = button('Clear Lightmaps', () => {
    draft.lightmap = null;
    mapPath.textContent = 'Save to remove lightmaps from this scene.';
    clear.disabled = true;
  });
  clear.disabled = !draft.lightmap;
  const fields = [
    h('p', {
      text: 'Mark static lights with Bake and static meshes with Lightmapped. Bake saves light and ambient occlusion, then saves the settings on this tab.',
    }),
    setting(
      'lightmapSizeMultiplier',
      number(
        'Texels per Unit',
        draft.lightmapSizeMultiplier,
        (v) => (draft.lightmapSizeMultiplier = v),
        1,
        128,
      ),
    ),
    setting(
      'lightmapMaxResolution',
      choice(
        'Max Resolution',
        String(draft.lightmapMaxResolution),
        Object.fromEntries([64, 128, 256, 512, 1024].map((n) => [n, String(n)])),
        (v) => (draft.lightmapMaxResolution = Number(v)),
      ),
    ),
    setting(
      'ambientBakeNumSamples',
      number(
        'AO Samples',
        draft.ambientBakeNumSamples,
        (v) => (draft.ambientBakeNumSamples = v),
        2,
        64,
      ),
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
  ];
  return { fields, changes: () => markChanged(mapPath, draft.lightmap !== saved.lightmap) };
}

function clusteredFields(
  draft: SceneSettings,
  _saved: SceneSettings,
  setting: Setting,
): TabContent {
  return tracked([
    ...['X', 'Y', 'Z'].map((axis, i) =>
      setting(
        'cells',
        number('Cells ' + axis, draft.cells[i]!, (v) => (draft.cells[i] = v), 1, 32),
        i,
      ),
    ),
    setting(
      'maxLights',
      number('Max Lights', draft.maxLights, (v) => (draft.maxLights = v), 1, 65535),
    ),
    setting(
      'maxLightsPerCell',
      number(
        'Lights per Cell',
        draft.maxLightsPerCell,
        (v) => (draft.maxLightsPerCell = v),
        1,
        255,
      ),
    ),
    setting(
      'shadowAtlasResolution',
      choice(
        'Shadow Atlas',
        String(draft.shadowAtlasResolution),
        RESOLUTIONS,
        (v) => (draft.shadowAtlasResolution = Number(v)),
      ),
    ),
    setting(
      'cookieAtlasResolution',
      choice(
        'Cookie Atlas',
        String(draft.cookieAtlasResolution),
        RESOLUTIONS,
        (v) => (draft.cookieAtlasResolution = Number(v)),
      ),
    ),
    setting(
      'shadowType',
      choice(
        'Shadow Type',
        draft.shadowType,
        { pcf1: 'PCF 1', pcf3: 'PCF 3', pcf5: 'PCF 5' },
        (v) => (draft.shadowType = v),
      ),
    ),
  ]);
}

function gsplatFields(draft: SceneSettings, _saved: SceneSettings, setting: Setting): TabContent {
  return tracked([
    setting(
      'gsplatRenderer',
      choice(
        'Splat Sorting',
        draft.gsplatRenderer,
        { auto: 'Auto', cpu: 'CPU', gpu: 'GPU (WebGPU)' },
        (v) => (draft.gsplatRenderer = v),
      ),
    ),
    setting(
      'gsplatMinPixelSize',
      number('Min Pixel Size', draft.gsplatMinPixelSize, (v) => (draft.gsplatMinPixelSize = v)),
    ),
    setting(
      'gsplatMinContribution',
      number(
        'Min Contribution (GPU)',
        draft.gsplatMinContribution,
        (v) => (draft.gsplatMinContribution = v),
      ),
    ),
    setting(
      'gsplatAlphaClipForward',
      number(
        'Opacity Cutoff',
        draft.gsplatAlphaClipForward,
        (v) => (draft.gsplatAlphaClipForward = v),
        0,
        1,
        'any',
      ),
    ),
  ]);
}
