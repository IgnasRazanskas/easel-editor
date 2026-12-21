import { describe, expect, it } from 'vitest';
import { iconAt, iconsIn, type ScreenIcon } from './camera-icons';

const icons: ScreenIcon<string>[] = [
  { target: 'far', icon: 'camera', x: 100, y: 100, depth: 20 },
  { target: 'near', icon: 'camera', x: 110, y: 100, depth: 5 },
  { target: 'apart', icon: 'camera', x: 300, y: 200, depth: 1 },
];

describe('component icons', () => {
  it('picks the icon under a point', () => {
    expect(iconAt(icons, { x: 89, y: 91 })).toBe('far');
    expect(iconAt(icons, { x: 300, y: 212 })).toBe('apart');
    expect(iconAt(icons, { x: 200, y: 100 })).toBeUndefined();
  });

  it('picks the nearest of overlapping icons', () => {
    expect(iconAt(icons, { x: 105, y: 100 })).toBe('near');
  });

  it('finds every icon a rectangle touches', () => {
    const found = iconsIn(icons, { x: 0, y: 0, width: 98, height: 90 });
    expect(found.map((i) => i.target)).toEqual(['far', 'near']);
  });
});
