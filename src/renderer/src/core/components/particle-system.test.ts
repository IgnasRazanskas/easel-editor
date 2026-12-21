import { describe, expect, it } from 'vitest';
import { Editor } from '../editor';
import { ParticleSystemComponent } from './particle-system';

describe('particle systems', () => {
  it('saves only changes in scenes and prefabs and follows texture moves', () => {
    const editor = new Editor();
    const object = editor.createParticleSystem();
    const system = object.getComponent(ParticleSystemComponent)!;
    expect(system.toJSON()).toEqual({ type: 'particle-system' });
    const data = {
      enabled: false,
      layers: ['Effects'],
      loop: false,
      emitterShape: 'box' as const,
      scaleGraph: { type: 0, keys: [0, 1, 1, 4] },
      colorMap: 'puff.png',
    };
    system.setProperties(data);
    editor.followFiles(new Map([['puff.png', 'smoke.png']]));
    const saved = { type: 'particle-system', ...data, colorMap: 'smoke.png' };
    const prefab = editor.prefabs.create(object, 'prefabs');
    expect(editor.library.prefabFile(prefab).contents).toContain('smoke.png');
    editor.openScene(editor.serialize(), null);
    const copy = editor.scene.findById(object.id)!.getComponent(ParticleSystemComponent)!;
    expect(copy.toJSON()).toEqual(saved);
    expect(copy.getProperty('numParticles')).toBe(64);
  });

  it.each([
    { numParticles: 0 },
    { numParticles: 1.5 },
    { numParticles: 4097 },
    { lifetime: 0 },
    { rate: -1 },
    { emitterShape: 'cone' },
    { emitterExtents: [0, 1, -1] },
    { blend: 'normal' },
    { preWarm: 1 },
    { colorMap: '' },
    { scaleGraph: { type: 1, keys: [0, -1] } },
    { alphaGraph: { type: 0, keys: [0, 2] } },
    {
      velocityGraph: {
        type: 1,
        keys: [
          [0, 1],
          [0, 2],
        ],
      },
    },
    {
      colorGraph: {
        type: 0,
        keys: [
          [0, 1],
          [1, 1],
          [0, 1],
        ],
      },
    },
    { scaleGraph: { type: 0, keys: [0, 1, 0, 2] } },
    { scaleGraph: { type: 4, keys: [0, 1, 2] } },
  ])('rejects invalid settings %j', (values) => {
    expect(() => ParticleSystemComponent.fromJSON({ type: 'particle-system', ...values })).toThrow(
      TypeError,
    );
  });
});
