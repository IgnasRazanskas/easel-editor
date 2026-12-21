import {
  particleDefaults,
  type ParticleSettings,
} from '../../../main/projects/template/src/easel/particles.js';
import { particleRanges, type ParticleSystemComponent } from '../core/components/particle-system';
import type { Editor } from '../core/editor';
import { assetField } from './asset-field';
import { curveField } from './curve-field';
import { h } from './dom';
import {
  checkboxField,
  numberField,
  selectField,
  vec3Field,
  visibleIf,
  type Field,
} from './fields';

const smoke: ParticleSettings = {
  ...particleDefaults,
  lifetime: 3,
  rate: 0.06,
  blend: 'alpha',
  velocityGraph: {
    type: 0,
    keys: [
      [0, 0, 1, 0.3],
      [0, 1, 1, 0.5],
      [0, 0],
    ],
  },
  rotationSpeedGraph: { type: 0, keys: [0, 30] },
  scaleGraph: { type: 0, keys: [0, 0.2, 1, 1] },
  colorGraph: {
    type: 0,
    keys: [
      [0, 0.3, 1, 0.8],
      [0, 0.3, 1, 0.8],
      [0, 0.3, 1, 0.8],
    ],
  },
  alphaGraph: { type: 1, keys: [0, 0, 0.15, 0.35, 1, 0] },
};

export function particleFields(editor: Editor, systems: ParticleSystemComponent[]): Field[] {
  const { history } = editor;
  const preset = (name: string, values: ParticleSettings): HTMLButtonElement => {
    const button = h('button', {
      class: 'list-add',
      text: name,
      title: 'Apply the ' + name + ' preset',
      attrs: { type: 'button' },
    });
    button.addEventListener('click', () =>
      history.transact('Apply ' + name, () => {
        for (const system of systems) system.setProperties(values);
      }),
    );
    return button;
  };
  const restart = h('button', {
    class: 'list-add',
    text: 'Restart Preview',
    attrs: { type: 'button' },
  });
  restart.addEventListener('click', () =>
    editor.events.emit(
      'restart-particles',
      systems.map((s) => s.gameObject!),
    ),
  );
  const fields: Field[] = [
    {
      element: h(
        'div',
        { class: 'particle-actions' },
        preset('Fire', particleDefaults),
        preset('Smoke', smoke),
        restart,
      ),
      refresh: () => undefined,
    },
  ];
  const add = (property: keyof ParticleSettings, field: Field): void => {
    fields.push({ ...field, property });
  };
  const scalar = (key: keyof typeof particleRanges, label: string, show?: () => boolean): void => {
    const field = numberField(
      label,
      systems,
      (s) => s.getProperty(key),
      (s, v) => s.setProperty(key, key === 'numParticles' ? Math.round(v) : v),
      history,
      particleRanges[key],
    );
    add(key, show ? visibleIf(show, field) : field);
  };
  const toggle = (key: 'autoplay' | 'loop' | 'preWarm' | 'localSpace', label: string): void =>
    add(
      key,
      checkboxField(
        label,
        systems,
        (s) => s.getProperty(key),
        (s, v) => s.setProperty(key, v),
        history,
      ),
    );
  const graph = (
    key: 'velocityGraph' | 'rotationSpeedGraph' | 'scaleGraph' | 'alphaGraph' | 'colorGraph',
    label: string,
  ): void => {
    const unit = key === 'alphaGraph' || key === 'colorGraph';
    add(
      key,
      curveField(
        label,
        systems,
        (s) => s.getProperty(key),
        (s, v) => s.setProperties({ [key]: v }),
        history,
        {
          gradient: key === 'colorGraph',
          channels: key === 'velocityGraph' ? ['X', 'Y', 'Z'] : undefined,
          min: unit || key === 'scaleGraph' ? 0 : undefined,
          max: unit ? 1 : undefined,
        },
      ),
    );
  };

  scalar('numParticles', 'Max Particles');
  scalar('lifetime', 'Lifetime (s)');
  scalar('rate', 'Interval (s)');
  toggle('loop', 'Loop');
  toggle('autoplay', 'Autoplay');
  toggle('preWarm', 'Prewarm');
  toggle('localSpace', 'Local Space');
  add(
    'emitterShape',
    selectField(
      'Shape',
      [
        { value: 'sphere', label: 'Sphere' },
        { value: 'box', label: 'Box' },
      ],
      systems,
      (s) => s.getProperty('emitterShape'),
      (s, v) => s.setProperty('emitterShape', v === 'box' ? 'box' : 'sphere'),
      history,
    ),
  );
  scalar('emitterRadius', 'Radius', () =>
    systems.every((s) => s.getProperty('emitterShape') === 'sphere'),
  );
  add(
    'emitterExtents',
    visibleIf(
      () => systems.every((s) => s.getProperty('emitterShape') === 'box'),
      vec3Field(
        'Box Size',
        systems,
        (s) => s.getProperty('emitterExtents'),
        (s, size) => {
          const limit = (n: number) => Math.min(1000, Math.max(0, n));
          s.setProperty('emitterExtents', [limit(size[0]), limit(size[1]), limit(size[2])]);
        },
        history,
      ),
    ),
  );
  scalar('initialVelocity', 'Initial Speed');
  graph('velocityGraph', 'Velocity');
  graph('rotationSpeedGraph', 'Spin');
  graph('scaleGraph', 'Size');
  graph('colorGraph', 'Color');
  graph('alphaGraph', 'Opacity');
  add(
    'blend',
    selectField(
      'Blend',
      [
        { value: 'alpha', label: 'Alpha' },
        { value: 'additive', label: 'Additive' },
      ],
      systems,
      (s) => s.getProperty('blend'),
      (s, v) => s.setProperty('blend', v === 'alpha' ? 'alpha' : 'additive'),
      history,
    ),
  );
  scalar('intensity', 'Intensity');
  add(
    'colorMap',
    assetField(
      'Texture',
      { paths: editor.library.pathsOfType('texture'), canShow: true },
      editor,
      systems,
      (s) => s.getProperty('colorMap'),
      (s, path) => s.setProperty('colorMap', path),
    ),
  );
  return fields;
}
