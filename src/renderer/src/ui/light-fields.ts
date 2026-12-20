import type { LightSettings } from '../../../main/projects/template/src/easel/lighting.js';
import type { LightComponent } from '../core/components/light';
import type { Editor } from '../core/editor';
import { assetField } from './asset-field';
import {
  checkboxField,
  colorField,
  groupField,
  numberField,
  selectField,
  visibleIf,
  type Field,
} from './fields';

type NumericKey = {
  [K in keyof LightSettings]: LightSettings[K] extends number ? K : never;
}[keyof LightSettings];

export function lightFields(editor: Editor, lights: LightComponent[]): Field[] {
  const { history } = editor;
  const textures = { paths: editor.library.pathsOfType('texture') };
  const fields: Field[] = [];
  const add = (property: keyof LightSettings, field: Field, show?: () => boolean): void => {
    fields.push({ ...(show ? visibleIf(show, field) : field), property });
  };
  function choice(
    key: 'lightType' | 'shape' | 'falloff' | 'shadowType',
    label: string,
    options: Record<string, string>,
    show?: () => boolean,
  ): void {
    add(
      key,
      selectField(
        label,
        Object.entries(options).map(([value, label]) => ({ value, label })),
        lights,
        (l) => l.getProperty(key),
        (l, v) => l.setProperties({ [key]: v }),
        history,
      ),
      show,
    );
  }
  function scalar(
    key: NumericKey,
    label: string,
    show?: () => boolean,
    min = 0,
    max?: number,
  ): void {
    add(
      key,
      numberField(
        label,
        lights,
        (l) => l.getProperty(key),
        (light, v) => {
          if (key === 'outerConeAngle')
            light.setProperties({
              outerConeAngle: v,
              innerConeAngle: Math.min(v, light.getProperty('innerConeAngle')),
            });
          else if (key === 'innerConeAngle')
            light.setProperties({
              innerConeAngle: Math.min(v, light.getProperty('outerConeAngle')),
            });
          else light.setProperties({ [key]: v });
        },
        history,
        { min, max },
      ),
      show,
    );
  }
  const spot = () => lights.every((l) => l.getProperty('lightType') === 'spot');
  const local = () => lights.every((l) => l.getProperty('lightType') !== 'directional');
  const shadows = () => lights.every((l) => l.getProperty('castShadows'));
  const directional = () =>
    shadows() && lights.every((l) => l.getProperty('lightType') === 'directional');
  choice('lightType', 'Type', { directional: 'Directional', point: 'Point', spot: 'Spot' });
  add(
    'color',
    colorField(
      'Color',
      lights,
      (l) => l.getProperty('color'),
      (l, color) => l.setProperties({ color }),
      history,
    ),
  );
  scalar('intensity', 'Intensity');
  add(
    'bake',
    checkboxField(
      'Bake',
      lights,
      (l) => l.getProperty('bake'),
      (l, bake) => l.setProperties({ bake }),
      history,
    ),
  );
  choice('shape', 'Shape', {
    punctual: 'Punctual',
    rect: 'Rectangle',
    disk: 'Disk',
    sphere: 'Sphere',
  });
  scalar('range', 'Range', local, 0.01);
  choice('falloff', 'Falloff', { linear: 'Linear', inverseSquared: 'Inverse Squared' }, local);
  scalar('innerConeAngle', 'Inner Cone', spot, 0, 90);
  scalar('outerConeAngle', 'Outer Cone', spot, 0, 90);
  add(
    'cookie',
    assetField(
      'Cookie',
      textures,
      editor,
      lights,
      (l) => l.getProperty('cookie'),
      (l, cookie) => l.setProperties({ cookie }),
    ),
    spot,
  );
  const faces = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'].map((name, i) =>
    assetField(
      name,
      textures,
      editor,
      lights,
      (l) => l.getProperty('cookieFaces')[i] ?? null,
      (l, path) => {
        const cookieFaces = [...l.getProperty('cookieFaces')];
        cookieFaces[i] = path;
        l.setProperties({ cookieFaces });
      },
    ),
  );
  add('cookieFaces', groupField('Cookie', faces), () =>
    lights.every((l) => l.getProperty('lightType') === 'point'),
  );
  scalar('cookieIntensity', 'Cookie Intensity', local, 0, 1);
  add(
    'castShadows',
    checkboxField(
      'Cast Shadows',
      lights,
      (l) => l.getProperty('castShadows'),
      (l, castShadows) => l.setProperties({ castShadows }),
      history,
    ),
  );
  choice('shadowType', 'Shadow Type', { pcf1: 'PCF 1', pcf3: 'PCF 3', pcf5: 'PCF 5' }, shadows);
  function integers(
    key: 'shadowResolution' | 'numCascades',
    label: string,
    values: number[],
    show: () => boolean,
  ): void {
    add(
      key,
      selectField(
        label,
        values.map((v) => ({ value: String(v), label: String(v) })),
        lights,
        (l) => String(l.getProperty(key)),
        (l, v) => l.setProperties({ [key]: Number(v) }),
        history,
      ),
      show,
    );
  }
  integers('shadowResolution', 'Resolution', [128, 256, 512, 1024, 2048, 4096], shadows);
  scalar('shadowBias', 'Bias', shadows, 0, 1);
  scalar('normalOffsetBias', 'Normal Bias', shadows, 0, 1);
  scalar('shadowDistance', 'Distance', directional, 0.01);
  integers('numCascades', 'Cascades', [1, 2, 3, 4], directional);
  scalar('cascadeDistribution', 'Distribution', directional, 0, 1);
  return fields;
}
