import { describe, expect, it } from 'vitest';
import { uniqueName } from './naming';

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
