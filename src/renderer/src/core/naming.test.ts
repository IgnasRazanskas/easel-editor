import { describe, expect, it } from 'vitest';
import { labelFromName, uniqueName } from './naming';

describe('labelFromName', () => {
  it('turns names from code into words', () => {
    expect(labelFromName('moveSpeed')).toBe('Move Speed');
    expect(labelFromName('spawn_point')).toBe('Spawn Point');
    expect(labelFromName('level2Boss')).toBe('Level2 Boss');
    expect(labelFromName('_target')).toBe('Target');
  });
});

describe('uniqueName', () => {
  it('keeps a free name', () => {
    expect(uniqueName('Cube', ['Sphere'])).toBe('Cube');
  });

  it('numbers taken names like Unity', () => {
    expect(uniqueName('Cube', ['Cube'])).toBe('Cube (1)');
    expect(uniqueName('Cube', ['Cube', 'Cube (1)'])).toBe('Cube (2)');
  });

  it('uses the stem of a name that is already numbered', () => {
    expect(uniqueName('Cube (1)', ['Cube', 'Cube (1)'])).toBe('Cube (2)');
  });
});
